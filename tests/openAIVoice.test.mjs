import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { parseOfflineVoiceCommand } from '../src/voiceTodo.ts';
import { createVoiceRelay, createVoiceRelayHandler } from '../server/voiceRelay.mjs';
import { decodeOpenAIVoiceResult, fetchOpenAIVoiceTodo, fetchOpenAIVoiceTranscript, matchVoiceTask, resolveSpokenReminderDate, validateVoiceConnection } from '../src/openAIVoice.ts';

const token = 'a'.repeat(32);
const transcript = 'fix toulet leaking musluk list house and grocerie tomorrow at 9am repeat weekly';
const task = {
  action: 'create', query: null, highPriority: false,
  title: 'Fix the leaking toilet', lists: ['House', 'Groceries'],
  date: '2026-11-29', time: '09:00', repeat: 'weekly', note: null,
};
const context = {
  language: 'auto', source: 'navigation', lists: ['House', 'Groceries'], currentList: 'House',
  localDate: '2026-11-28', localTime: '17:15', timeZone: 'Europe/Istanbul',
};

async function sendRecording(server, accessToken = token, firebase = false, voiceContext = context, liveTranscript, realtimeLanguage) {
  const form = new FormData();
  form.set('context', JSON.stringify(voiceContext));
  if (liveTranscript === undefined) {
    form.set('audio', new Blob([new Uint8Array(100)], { type: 'audio/wav' }), 'recording.wav');
  } else {
    form.set('transcript', liveTranscript);
  }
  const body = new Response(form);
  const bytes = Buffer.from(await body.arrayBuffer());
  const request = Readable.from(firebase ? [] : [bytes]);
  if (firebase) request.rawBody = bytes;
  request.method = 'POST';
  request.url = firebase ? '/' : '/voice';
  request.headers = {
    authorization: `Bearer ${accessToken}`,
    'content-type': body.headers.get('content-type'),
    ...(realtimeLanguage && { 'x-localtodo-realtime': realtimeLanguage }),
  };

  return new Promise((resolve) => {
    const response = new EventEmitter();
    response.writeHead = (status) => { response.status = status; };
    response.end = (json) => resolve({ status: response.status, body: JSON.parse(json) });
    if (typeof server === 'function') void server(request, response);
    else server.emit('request', request, response);
  });
}

test('relays mixed-language audio and turns a structured result into one draft with two lists', async () => {
  const requests = [];
  const server = createVoiceRelay({
    apiKey: 'test-key',
    accessToken: token,
    fetchOpenAI: async (url, request) => {
      requests.push(url);
      if (url.endsWith('/audio/transcriptions')) {
        assert.equal(request.body.get('model'), 'gpt-transcribe');
        assert.deepEqual(request.body.getAll('languages[]'), ['en', 'tr']);
        assert.equal(request.body.get('file').size, 100);
        return Response.json({ text: transcript });
      }
      const params = JSON.parse(request.body);
      assert.equal(params.text.format.strict, true);
      assert.equal(params.store, false);
      assert.equal(params.model, 'gpt-6-luna');
      assert.equal(params.reasoning.effort, 'none');
      assert.equal(params.prompt_cache_key, 'localtodo-voice-v2');
      assert.ok(Number.isInteger(params.max_output_tokens) && params.max_output_tokens >= 400);
      assert.deepEqual(JSON.parse(params.input), { ...context, transcript });
      return Response.json({
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(task) }] }],
      });
    },
  });

  const response = await sendRecording(server);
  assert.equal(response.status, 200);
  assert.deepEqual(requests, ['https://api.openai.com/v1/audio/transcriptions', 'https://api.openai.com/v1/responses']);
  assert.deepEqual(decodeOpenAIVoiceResult(response.body, context.lists), {
    action: 'create', title: 'Fix the leaking toilet', lists: ['House', 'Groceries'],
    date: '2026-11-29', time: { hours: 9, minutes: 0 }, repeat: 'weekly', transcript, note: '',
  });
});

test('rejects unauthenticated requests before using either model', async () => {
  const server = createVoiceRelay({
    apiKey: 'test-key',
    accessToken: token,
    fetchOpenAI: () => assert.fail('OpenAI should not be called'),
  });
  assert.equal((await sendRecording(server, 'invalid')).status, 401);
});

test('keeps known list labels once and discards invalid schedules', () => {
  const decoded = decodeOpenAIVoiceResult({
    transcript,
    task: { ...task, lists: ['House', 'Unknown', 'House'], date: '2026-02-30', time: '24:30', repeat: 'every other week' },
  }, context.lists);
  assert.deepEqual(decoded.lists, ['House']);
  assert.equal(decoded.date, undefined);
  assert.equal(decoded.time, undefined);
  assert.equal(decoded.repeat, undefined);
  assert.match(decoded.note, /Review the list selection/);
  assert.match(decoded.note, /Review the reminder/);
});

test('anchors a clock-only reminder to the next occurrence using the device date', () => {
  const now = new Date(2026, 10, 28, 17, 15);
  assert.equal(resolveSpokenReminderDate(undefined, { hours: 18, minutes: 0 }, undefined, now), '2026-11-28');
  assert.equal(resolveSpokenReminderDate(undefined, { hours: 9, minutes: 0 }, 'daily', now), '2026-11-29');
  assert.equal(resolveSpokenReminderDate(undefined, { hours: 9, minutes: 0 }, 'weekly', now), '2026-11-28');
  assert.equal(resolveSpokenReminderDate('2026-12-04', { hours: 9, minutes: 0 }, 'weekly', now), '2026-12-04');
});

test('requires an HTTPS endpoint and the separate relay token', () => {
  assert.deepEqual(validateVoiceConnection('https://voice.example/voice', token), { url: 'https://voice.example/voice', token });
  assert.throws(() => validateVoiceConnection('http://voice.example/voice', token), /HTTPS/);
  assert.equal(validateVoiceConnection('https://voice.example/', token).url, 'https://voice.example/');
  assert.throws(() => validateVoiceConnection('https://user@voice.example/', token), /HTTPS/);
  assert.throws(() => validateVoiceConnection('https://voice.example/voice', ''), /token/);
});


test('distinguishes text search, list browsing, and high-priority list commands from creation', () => {
  const decode = (command) => decodeOpenAIVoiceResult({
    transcript: 'dictated command',
    task: { title: '', lists: [], note: null, ...command },
  }, context.lists);
  assert.deepEqual(decode({ action: 'search', query: 'leaky faucet' }), {
    action: 'search', query: 'leaky faucet', list: undefined, highPriority: false, transcript: 'dictated command', note: '',
  });
  assert.deepEqual(decode({ action: 'show_list', lists: ['House'], highPriority: true }), {
    action: 'show_list', query: '', list: 'House', highPriority: true, priority: 'High', transcript: 'dictated command', note: '',
  });
  assert.equal(decode({ action: 'show_lists' }).action, 'show_lists');
  assert.throws(() => decode({ action: 'show_list', lists: ['Unknown'] }), /match that list/);
});

test('recognizes common offline navigation phrases without creating tasks', () => {
  const parse = (text) => parseOfflineVoiceCommand(text, context.lists, context.currentList);
  assert.equal(parse('search for faucet').query, 'faucet');
  assert.equal(parse('Musluk ara.').query, 'Musluk');
  assert.equal(parse('bring me this list').list, 'House');
  assert.equal(parse('show important ones in Groceries').highPriority, true);
  assert.equal(parse('show my lists').action, 'show_lists');
  assert.equal(parse('Buy milk'), null);
});


test('accepts the raw request body provided by Cloud Functions without requiring a /voice path', async () => {
  const handler = createVoiceRelayHandler({
    route: null, apiKey: 'test-key', accessToken: token,
    fetchOpenAI: async () => Response.json({ text: '' }),
  });
  assert.deepEqual(await sendRecording(handler, token, true), { status: 200, body: { transcript: '', task: null } });
});

test('validates supported app controls and distinguishes them from task creation', () => {
  const decode = (command) => decodeOpenAIVoiceResult({
    transcript: 'complete task change taps', task: { action: 'control', command, query: 'change taps', lists: [] },
  }, context.lists);
  assert.equal(decode('complete_task').command, 'complete_task');
  assert.throws(() => decode('invented_control'), /unavailable/);
  assert.equal(parseOfflineVoiceCommand('Open notifications', context.lists, null).command, 'notifications');
  assert.equal(parseOfflineVoiceCommand('Save draft', context.lists, null, 'drawer').command, 'save_draft');
  assert.equal(parseOfflineVoiceCommand('Rename the title to Change taps', context.lists, null, 'drawer').query, 'Change taps');
});

test('resolves a named task locally and rejects ambiguous targets', () => {
  const first = { text: 'Fix the leaking toilet' };
  const second = { text: 'Fix kitchen faucet' };
  assert.equal(matchVoiceTask('the leaking toilet', [first, second]), first);
  assert.equal(matchVoiceTask('Fix the leaking toilet!', [first, second]), first);
  assert.throws(() => matchVoiceTask('fix', [first, second]), /Several tasks/);
  assert.throws(() => matchVoiceTask('unrecognized', [first]), /could not find/);
});


test('returns a distinct code for OpenAI quota errors', async () => {
  const server = createVoiceRelay({
    apiKey: 'test-key', accessToken: token,
    fetchOpenAI: async () => Response.json({ error: { code: 'insufficient_quota' } }, { status: 429 }),
  });
  const response = await sendRecording(server);
  assert.equal(response.status, 429);
  assert.equal(response.body.code, 'openai_quota');
});


test('routes clear date, tag, and priority searches without a second OpenAI call', async () => {
  for (const [phrase, expected] of [
    ['Önümüzdeki üç gün neler var?', { dateRange: { start: '2026-11-29', end: '2026-12-01' } }],
    ["Bring me what's next for next week.", { dateRange: { start: '2026-11-30', end: '2026-12-06' } }],
    ['Show medium priority items in House.', { list: 'House', priority: 'Medium' }],
    ['Show items tagged errands.', { tags: ['Errands'] }],
  ]) {
    let calls = 0;
    const server = createVoiceRelay({
      apiKey: 'test-key', accessToken: token,
      fetchOpenAI: async (url) => {
        calls += 1;
        assert.match(url, /audio\/transcriptions$/);
        return Response.json({ text: phrase });
      },
    });
    const result = await sendRecording(server, token, false, { ...context, knownTags: ['Errands'] });
    assert.equal(result.status, 200);
    assert.equal(calls, 1);
    const task = decodeOpenAIVoiceResult(result.body, context.lists, ['Errands']);
    assert.equal(task.action, 'search');
    assert.equal(task.query, '');
    for (const [key, value] of Object.entries(expected)) assert.deepEqual(task[key], value);
  }
});

test('decodes priority and tags for new and existing drafts, preserving existing tag spelling', () => {
  const fields = { priority: 'Low', tags: ['#errands', 'Errands', 'New tag'] };
  for (const action of ['create', 'update_draft']) {
    const decoded = decodeOpenAIVoiceResult({ transcript, task: { ...task, ...fields, action } }, context.lists, ['Errands']);
    assert.equal(decoded.action, action);
    assert.equal(decoded.priority, 'Low');
    assert.deepEqual(decoded.tags, ['Errands', 'New tag']);
  }
});


test('decodes a bilingual editor update with a custom date and a three-hour routine', () => {
  const decoded = decodeOpenAIVoiceResult({
    transcript: 'Beş Aralık 2026 yap, House listesine al ve üç saatte bir rutin.',
    task: { action: 'update_draft', date: '2026-12-05', lists: ['House'], habit: '3h',
      pinned: false, clear: ['notes', 'invented'] },
  }, context.lists);
  assert.equal(decoded.action, 'update_draft');
  assert.equal(decoded.date, '2026-12-05');
  assert.equal(decoded.habit, '3h');
  assert.equal(decoded.pinned, false);
  assert.deepEqual(decoded.lists, ['House']);
  assert.deepEqual(decoded.clear, ['notes']);
});


test('uses the structured model fields even when the raw transcript is corrupted', () => {
  const decoded = decodeOpenAIVoiceResult({
    transcript: 'Denetmen bir zihne zarası bir merak görevi verir, tag Milton eric son ve hyp nosis.',
    task: { action: 'create', title: 'Denetmen bir zihne zararsız bir merak görevi verme',
      tags: ['miltonerickson', 'hypnosis'], date: null, notes: null },
  }, [], ['hypnosis']);
  assert.equal(decoded.action, 'create');
  assert.equal(decoded.title, 'Denetmen bir zihne zararsız bir merak görevi verme');
  assert.deepEqual(decoded.tags, ['miltonerickson', 'hypnosis']);
  assert.equal(decoded.date, undefined);
  assert.equal(decoded.notes, undefined);
});

test('submits an explicit content request and reads the model notes', async (t) => {
  const spoken = 'İçeriğe ekle, yarın adlı kitabı begendim.';
  const fetch = t.mock.method(globalThis, 'fetch', async (_url, request) => {
    assert.equal(request.body.get('transcript'), spoken);
    assert.equal(JSON.parse(request.body.get('context')).target, 'content');
    return Response.json({
      transcript: spoken,
      task: { action: 'update_draft', notes: 'Yarın adlı kitabı beğendim.', notesMode: 'append', date: null, tags: [] },
    });
  });
  const decoded = await fetchOpenAIVoiceTodo(
    { url: 'https://relay.test', token }, { transcript: spoken }, 'tr',
    'drawer', [], null, [], new AbortController().signal, 'content',
  );
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(decoded.action, 'update_draft');
  assert.equal(decoded.notes, 'Yarın adlı kitabı beğendim.');
  assert.equal(decoded.notesMode, 'append');
  assert.equal(decoded.date, undefined);
});

test('does not infer a date from the title of a book after the model has classified it', async () => {
  const spoken = 'Yarın adlı kitabı oku.';
  const server = createVoiceRelay({
    apiKey: 'test-key', accessToken: token,
    fetchOpenAI: async (url, request) => {
      assert.match(url, /responses$/);
      assert.match(JSON.parse(request.body).instructions, /Do not summarize or translate the title/);
      return Response.json({ status: 'completed', output: [{ type: 'message', content: [{
        type: 'output_text', text: JSON.stringify({ action: 'create', title: spoken, date: null, content: null }),
      }] }] });
    },
  });
  const result = await sendRecording(server, token, false, context, spoken);
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.task, { action: 'create', title: spoken, date: null });
});

test('keeps long live dictation and its final words in an editable title', async () => {
  const spoken = 'Malzemelerin tümünü sırayla kontrol et. '.repeat(220) + 'Son olarak mavi kutuyu aç.';
  const voiceContext = { ...context, language: 'tr' };
  const server = createVoiceRelay({
    apiKey: 'test-key', accessToken: token,
    fetchOpenAI: async (url, request) => {
      assert.match(url, /responses$/);
      const { input } = JSON.parse(request.body);
      assert.deepEqual(JSON.parse(input), {
        ...voiceContext, transcript: spoken,
      });
      return Response.json({ status: 'completed', output: [{ type: 'message', content: [{
        type: 'output_text', text: JSON.stringify({ action: 'create', title: spoken, date: null }),
      }] }] });
    },
  });

  const result = await sendRecording(server, token, false, voiceContext, spoken);
  assert.equal(result.status, 200);
  assert.equal(decodeOpenAIVoiceResult(result.body, voiceContext.lists).title, spoken);
});

test('mints a short-lived transcription credential only for relay clients', async () => {
  let calls = 0;
  let lastSession;
  const server = createVoiceRelay({
    apiKey: 'test-key',
    accessToken: token,
    fetchOpenAI: async (url, request) => {
      calls++;
      assert.match(url, /realtime\/client_secrets$/);
      const { session, expires_after } = JSON.parse(request.body);
      lastSession = session;
      assert.equal(session.type, 'transcription');
      assert.equal(session.audio.input.transcription.model, 'gpt-live-transcribe');
      assert.equal(session.audio.input.transcription.delay, 'medium');
      assert.equal(typeof session.audio.input.transcription.prompt, 'string');
      assert.ok(session.audio.input.transcription.prompt.length > 20);
      assert.deepEqual(session.audio.input.transcription.languages, ['tr', 'en']);
      assert.equal(session.audio.input.turn_detection, null);
      assert.equal(expires_after.seconds, 60);
      return Response.json({ value: 'ephemeral-test' });
    },
  });
  assert.equal((await sendRecording(server, 'wrong', false, context, undefined, 'auto')).status, 401);
  assert.equal((await sendRecording(server, token, false, context, undefined, 'xx')).status, 400);
  const response = await sendRecording(server, token, false, context, undefined, 'auto');
  assert.equal(response.status, 200);
  assert.equal(response.body.value, 'ephemeral-test');
  assert.equal(response.body.session.type, 'transcription');
  assert.equal(calls, 1);

  const jsonBody = Buffer.from(JSON.stringify({
    lists: ['House', 'Alışveriş <test>\n'],
    knownTags: ['hypnosis', 'miltonerickson'],
  }));
  const req = Readable.from([jsonBody]);
  req.method = 'POST';
  req.url = '/voice';
  req.headers = {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    'x-localtodo-realtime': 'auto',
  };
  const jsonResponse = await new Promise((resolve) => {
    const res = new EventEmitter();
    res.writeHead = (status) => { res.status = status; };
    res.end = (data) => resolve({ status: res.status, body: JSON.parse(data) });
    server.emit('request', req, res);
  });
  assert.equal(jsonResponse.status, 200);
  assert.ok(lastSession.audio.input.transcription.keywords.includes('House'));
  assert.ok(lastSession.audio.input.transcription.keywords.includes('hypnosis'));
  assert.ok(lastSession.audio.input.transcription.keywords.includes('Alışveriş test'));
  assert.ok(lastSession.audio.input.transcription.keywords.every((kw) => !/[<>\r\n]/.test(kw)));
});

test('sends a live transcript directly to the structured task model', async () => {
  const server = createVoiceRelay({
    apiKey: 'test-key',
    accessToken: token,
    fetchOpenAI: async (url, request) => {
      assert.match(url, /responses$/);
      assert.deepEqual(JSON.parse(JSON.parse(request.body).input), { ...context, transcript });
      return Response.json({
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(task) }] }],
      });
    },
  });
  assert.equal((await sendRecording(server, token, false, context, ' ')).status, 400);
  const response = await sendRecording(server, token, false, context, transcript);
  assert.equal(response.status, 200);
  assert.equal(response.body.task.title, task.title);
  assert.deepEqual(response.body.task.lists, task.lists);
});

test('relay only forwards content when the model grounds its operation in the transcript', async () => {
  let modelTask;
  const server = createVoiceRelay({
    apiKey: 'test-key', accessToken: token,
    fetchOpenAI: async (_url, request) => {
      const params = JSON.parse(request.body);
      assert.ok(params.text.format.schema.required.includes('content'));
      assert.match(params.instructions, /Normalize ordinary tag concepts to English/);
      return Response.json({ status: 'completed', output: [{ type: 'message', content: [{
        type: 'output_text', text: JSON.stringify(modelTask),
      }] }] });
    },
  });
  const inDrawer = { ...context, source: 'drawer', target: 'content' };
  modelTask = { action: 'create', title: 'Alex’i ara', tags: [{ label: 'hypnosis', phrase: 'tag hipnoz' }], clear: ['notes'],
    content: { instruction: "content'e yaz", mode: 'replace', text: 'Numara masada.' } };
  const unsolicited = await sendRecording(server, token, false, inDrawer, 'Alex’i ara, numara masada, tag hipnoz.');
  assert.deepEqual(unsolicited.body.task, { action: 'create', title: 'Alex’i ara', tags: ['hypnosis'], clear: [] });
  const requested = await sendRecording(server, token, false, inDrawer, "Alex’i ara, content’e yaz, numara masada, tag hipnoz.");
  assert.deepEqual(requested.body.task, {
    action: 'create', title: 'Alex’i ara', tags: ['hypnosis'], clear: [], notes: 'Numara masada.', notesMode: 'replace',
  });
  modelTask = { action: 'update_draft', clear: [], content: { instruction: 'içeriği sil', mode: 'clear', text: null } };
  const cleared = await sendRecording(server, token, false, inDrawer, 'İçeriği sil.');
  assert.deepEqual(cleared.body.task.clear, ['notes']);
});

test('drops an unspoken repeating tag while retaining the requested tag', async () => {
  let tags = [{ label: 'hypnosis', phrase: 'tag hipnoz' }, { label: 'Repeating', phrase: 'tag hipnoz' }];
  const server = createVoiceRelay({
    apiKey: 'test-key', accessToken: token,
    fetchOpenAI: async () => Response.json({ status: 'completed', output: [{ type: 'message', content: [{
      type: 'output_text', text: JSON.stringify({ action: 'create', title: 'Su iç', tags }),
    }] }] }),
  });
  const withKnownRepeating = { ...context, knownTags: ['Repeating', 'hypnosis'] };
  const unspoken = await sendRecording(server, token, false, withKnownRepeating, 'Su iç, her gün tekrar et, tag hipnoz.');
  assert.deepEqual(unspoken.body.task.tags, ['hypnosis']);
  tags = [{ label: 'miltonerickson', phrase: 'Tegmil ton eric son' }, { label: 'hypnosis', phrase: 'hipnoz' }];
  const shared = await sendRecording(server, token, false, withKnownRepeating, 'Su iç, Tegmil ton eric son ve hipnoz.');
  assert.deepEqual(shared.body.task.tags, ['miltonerickson', 'hypnosis']);
  tags = [{ label: 'Repeating', phrase: 'tag repeating' }];
  const requested = await sendRecording(server, token, false, withKnownRepeating, 'Su iç, tag repeating.');
  assert.deepEqual(requested.body.task.tags, ['Repeating']);
});

test('plain content dictation appends only when editing an existing task', async () => {
  const spoken = 'Kapı kodu 1234.';
  const server = createVoiceRelay({
    apiKey: 'test-key', accessToken: token,
    fetchOpenAI: async () => Response.json({ status: 'completed', output: [{ type: 'message', content: [{
      type: 'output_text', text: JSON.stringify({
        action: 'update_draft', content: { instruction: null, mode: 'append', text: spoken },
      }),
    }] }] }),
  });
  const drawer = { ...context, source: 'drawer', target: 'content' };
  const editing = await sendRecording(server, token, false, { ...drawer, editing: true }, spoken);
  const decoded = decodeOpenAIVoiceResult(editing.body, context.lists);
  assert.equal(decoded.action, 'update_draft');
  assert.equal(decoded.notes, spoken);
  assert.equal(decoded.notesMode, 'append');
  const newDraft = await sendRecording(server, token, false, drawer, spoken);
  assert.equal(newDraft.body.task.notes, undefined);
});

test('transcribes content audio without classifying task commands or fields', async () => {
  const spoken = 'Başlığı değiştir. Tomorrow at nine, add a tag.';
  const requests = [];
  const server = createVoiceRelay({
    apiKey: 'test-key', accessToken: token,
    fetchOpenAI: async (url) => {
      requests.push(url);
      assert.match(url, /\/audio\/transcriptions$/);
      return Response.json({ text: spoken });
    },
  });
  const drawer = { ...context, source: 'drawer', target: 'content', transcriptOnly: true };
  for (const editing of [undefined, true]) {
    const response = await sendRecording(server, token, false, { ...drawer, editing });
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, { transcript: spoken, task: null });
  }
  assert.equal(requests.length, 2);
});

test('reads only the transcript even when an older relay returns a task action', async (t) => {
  const spoken = 'Bunu sil. The final words stay in Content.';
  const fetch = t.mock.method(globalThis, 'fetch', async (_url, request) => {
    const sentContext = JSON.parse(request.body.get('context'));
    assert.equal(sentContext.transcriptOnly, true);
    assert.equal(sentContext.target, 'content');
    assert.equal(sentContext.draft, undefined);
    return Response.json({ transcript: spoken, task: { action: 'control', command: 'delete_task' } });
  });
  assert.equal(await fetchOpenAIVoiceTranscript(
    { url: 'https://relay.test', token }, '/test/recording.wav', 'auto', new AbortController().signal,
  ), spoken);
  assert.equal(fetch.mock.callCount(), 1);
});

test('decodes a routine copy without requiring a new title or notes', () => {
  const result = decodeOpenAIVoiceResult({
    transcript: 'Bunu kopyalayıp üç saatte bir rutinlere ekle.',
    task: { action: 'copy_draft', title: '', habit: '3h', lists: [], tags: [] },
  }, []);
  assert.equal(result.action, 'copy_draft');
  assert.equal(result.habit, '3h');
  assert.deepEqual(result.lists, []);
  assert.equal(result.notes, undefined);
});

test('supports mid-utterance and follow-up draft self-corrections for title, tags, and content', async (t) => {
  let modelTask;
  let capturedInput;
  const server = createVoiceRelay({
    apiKey: 'test-key',
    accessToken: token,
    fetchOpenAI: async (_url, request) => {
      const params = JSON.parse(request.body);
      assert.match(params.instructions, /Self-corrections and follow-up fixes/);
      capturedInput = JSON.parse(params.input);
      return Response.json({
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(modelTask) }] }],
      });
    },
  });

  // Mid-utterance tag self-correction across a sentence boundary.
  modelTask = {
    action: 'create',
    title: 'Süt al',
    tags: [{ label: 'shopping', phrase: 'alışveriş' }],
    content: null,
  };
  const midSentenceTag = await sendRecording(
    server, token, false, { ...context, source: 'drawer' }, 'Süt al, etiket iş. Hayır iş değil alışveriş.',
  );
  assert.deepEqual(midSentenceTag.body.task.tags, ['shopping']);

  // Follow-up draft correction: replaces title and tag against existing draft context.
  const draftContext = {
    ...context,
    source: 'drawer',
    draft: {
      title: 'Marketten süt al',
      tags: ['work'],
      date: '2026-11-29',
      lastTranscript: 'Yarın marketten süt al, etiket iş.',
    },
  };
  modelTask = {
    action: 'update_draft',
    title: 'Marketten su al',
    tags: [{ label: 'personal', phrase: 'personal' }],
    tagMode: 'replace',
    content: { instruction: 'içerikte kapı kodu yerine zil kodu yap', mode: 'replace', text: 'Zil kodu 4567.' },
  };
  const followUp = await sendRecording(
    server, token, false, draftContext, 'Hayır süt değil su, iş değil personal, içerikte kapı kodu yerine zil kodu yap.',
  );
  assert.equal(followUp.status, 200);
  assert.deepEqual(capturedInput.draft, draftContext.draft);
  assert.deepEqual(followUp.body.task.tags, ['personal']);
  assert.equal(followUp.body.task.notes, 'Zil kodu 4567.');
  const decoded = decodeOpenAIVoiceResult(followUp.body, context.lists, ['work', 'personal']);
  assert.equal(decoded.action, 'update_draft');
  assert.equal(decoded.title, 'Marketten su al');
  assert.deepEqual(decoded.tags, ['personal']);
  assert.equal(decoded.tagMode, 'replace');
  assert.equal(decoded.notes, 'Zil kodu 4567.');

  // fetchOpenAIVoiceTodo forwards draft context when source is drawer.
  const fetchMock = t.mock.method(globalThis, 'fetch', async (_url, request) => {
    const sentContext = JSON.parse(request.body.get('context'));
    assert.deepEqual(sentContext.draft, { title: 'Marketten süt al', tags: ['work'] });
    return Response.json({
      transcript: 'Hayır süt değil su.',
      task: { action: 'update_draft', title: 'Marketten su al', lists: [], tags: [] },
    });
  });
  const clientResult = await fetchOpenAIVoiceTodo(
    { url: 'https://relay.test', token },
    { transcript: 'Hayır süt değil su.' },
    'tr',
    'drawer',
    context.lists,
    null,
    ['work'],
    new AbortController().signal,
    'title',
    false,
    { title: 'Marketten süt al', tags: ['work'] },
  );
  assert.equal(fetchMock.mock.callCount(), 1);
  assert.equal(clientResult.action, 'update_draft');
  assert.equal(clientResult.title, 'Marketten su al');
});

test('supports Turkish multi-day, recency, created-date, overdue, priority, and tag searches', async () => {
  const cases = [
    ['Bugün ve yarın olanları getir.', { dateRange: { start: '2026-11-28', end: '2026-11-29' } }],
    ['En son eklenenleri getir.', { sortBy: 'newest' }],
    ['Bugün eklediklerimi getir.', { createdRange: { start: '2026-11-28', end: '2026-11-28' }, sortBy: 'newest' }],
    ['Dün eklediklerimi göster.', { createdRange: { start: '2026-11-27', end: '2026-11-27' }, sortBy: 'newest' }],
    ['Gecikenleri getir.', { overdueOnly: true }],
    ['Tarihsiz görevleri getir.', { noDate: true }],
    ['Yüksek öncelikli görevleri getir.', { priority: 'High' }],
    ['Errands etiketli görevleri getir.', { tags: ['Errands'] }],
    ['Rutinleri getir.', { routinesOnly: true }],
    ['Sabitlenenleri getir.', { pinned: true }],
    ['Tekrarlayanları getir.', { repeatingOnly: true }],
  ];
  for (const [phrase, expected] of cases) {
    const server = createVoiceRelay({
      apiKey: 'test-key',
      accessToken: token,
      fetchOpenAI: () => assert.fail(`Expected fast search for "${phrase}"`),
    });
    const result = await sendRecording(server, token, false, { ...context, knownTags: ['Errands'] }, phrase);
    assert.equal(result.status, 200);
    const decoded = decodeOpenAIVoiceResult(result.body, context.lists, ['Errands']);
    assert.equal(decoded.action, 'search');
    for (const [key, value] of Object.entries(expected)) {
      assert.deepEqual(decoded[key], value);
    }
  }
});

test('forwards timestamped recentTasks context to the model and decodes compound search filters', async (t) => {
  let capturedInput;
  const recentTasks = [
    { title: 'Şok Marketten süt al', lists: ['Groceries'], tags: ['shopping'], date: '2026-11-29', priority: 'High', createdAt: '2026-11-28 17:10' },
  ];
  const server = createVoiceRelay({
    apiKey: 'test-key',
    accessToken: token,
    fetchOpenAI: async (_url, request) => {
      capturedInput = JSON.parse(JSON.parse(request.body).input);
      return Response.json({
        status: 'completed',
        output: [{
          type: 'message',
          content: [{
            type: 'output_text',
            text: JSON.stringify({
              action: 'search',
              query: null,
              lists: ['House'],
              tags: [{ label: 'hypnosis', phrase: 'hipnoz etiketli' }],
              createdRange: { start: '2026-11-26', end: '2026-11-28' },
              sortBy: 'newest',
              pinned: true,
              routinesOnly: false,
              repeatingOnly: false,
              overdueOnly: false,
              noDate: false,
            }),
          }],
        }],
      });
    },
  });
  const response = await sendRecording(
    server, token, false, { ...context, knownTags: ['hypnosis'], recentTasks },
    'House listesindeki son 3 günde eklenen sabitlenmiş hipnoz etiketli görevleri getir.',
  );
  assert.equal(response.status, 200);
  assert.deepEqual(capturedInput.recentTasks, recentTasks);
  const decoded = decodeOpenAIVoiceResult(response.body, context.lists, ['hypnosis']);
  assert.equal(decoded.action, 'search');
  assert.equal(decoded.list, 'House');
  assert.deepEqual(decoded.tags, ['hypnosis']);
  assert.deepEqual(decoded.createdRange, { start: '2026-11-26', end: '2026-11-28' });
  assert.equal(decoded.sortBy, 'newest');
  assert.equal(decoded.pinned, true);

  const fetchMock = t.mock.method(globalThis, 'fetch', async (_url, request) => {
    const sent = JSON.parse(request.body.get('context'));
    assert.deepEqual(sent.recentTasks, recentTasks);
    return Response.json({
      transcript: 'En son eklediğim görevi aç.',
      task: { action: 'control', command: 'open_task', query: 'Şok Marketten süt al', lists: [] },
    });
  });
  const opened = await fetchOpenAIVoiceTodo(
    { url: 'https://relay.test', token },
    { transcript: 'En son eklediğim görevi aç.' },
    'tr',
    'navigation',
    context.lists,
    null,
    ['shopping'],
    new AbortController().signal,
    'title',
    false,
    undefined,
    recentTasks,
  );
  assert.equal(fetchMock.mock.callCount(), 1);
  assert.equal(opened.action, 'control');
  assert.equal(opened.query, 'Şok Marketten süt al');
});

test('mints Soniox stt-rt-v6 temporary key when configured and falls back to OpenAI on Soniox failure', async () => {
  const calls = [];
  const server = createVoiceRelay({
    apiKey: 'openai-key',
    accessToken: token,
    sonioxApiKey: 'soniox-master-key',
    fetchOpenAI: async (url, init) => {
      calls.push({ url, auth: init.headers.Authorization, body: JSON.parse(init.body) });
      return Response.json({ api_key: 'snx_temp_xyz', expires_at: '2026-11-30T07:00:00Z' }, { status: 201 });
    },
  });
  const ok = await sendRecording(server, token, false, context, undefined, 'auto');
  assert.equal(ok.status, 200);
  assert.equal(ok.body.provider, 'soniox');
  assert.equal(ok.body.value, 'snx_temp_xyz');
  assert.equal(ok.body.url, 'wss://stt-rt.soniox.com/transcribe-websocket');
  assert.equal(ok.body.config.model, 'stt-rt-v6');
  assert.equal(ok.body.config.audio_format, 'pcm_s16le');
  assert.equal(ok.body.config.sample_rate, 24000);
  assert.deepEqual(ok.body.config.language_hints, ['tr', 'en']);
  assert.equal(ok.body.config.enable_language_identification, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.soniox.com/v1/auth/temporary-api-key');
  assert.equal(calls[0].auth, 'Bearer soniox-master-key');
  assert.equal(calls[0].body.usage_type, 'transcribe_websocket');
  assert.equal(calls[0].body.single_use, true);
  assert.equal(calls[0].body.max_session_duration_seconds, 120);

  // Automatic fallback to OpenAI realtime if Soniox temporary-key endpoint fails.
  const fallbackUrls = [];
  const fallbackServer = createVoiceRelay({
    apiKey: 'openai-key',
    accessToken: token,
    sonioxApiKey: 'soniox-master-key',
    fetchOpenAI: async (url) => {
      fallbackUrls.push(url);
      if (url.includes('soniox.com')) return new Response('down', { status: 503 });
      return Response.json({ value: 'ek_openai_fallback' });
    },
  });
  const fallback = await sendRecording(fallbackServer, token, false, context, undefined, 'tr');
  assert.equal(fallback.status, 200);
  assert.equal(fallback.body.provider, 'openai');
  assert.equal(fallback.body.value, 'ek_openai_fallback');
  assert.deepEqual(fallbackUrls, [
    'https://api.soniox.com/v1/auth/temporary-api-key',
    'https://api.openai.com/v1/realtime/client_secrets',
  ]);
});

test('accepts bare content/içerik cues without requiring an extra verb and instructs verbatim title preservation', async () => {
  let modelTask;
  let capturedInstructions = '';
  const server = createVoiceRelay({
    apiKey: 'test-key',
    accessToken: token,
    fetchOpenAI: async (_url, request) => {
      capturedInstructions = JSON.parse(request.body).instructions;
      return Response.json({
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(modelTask) }] }],
      });
    },
  });

  // Bare "content ..." cue without verb "yaz"
  modelTask = {
    action: 'create',
    title: 'Doktoru arayıp randevu al',
    content: { instruction: 'content', mode: 'replace', text: 'Kan tahlili sonuçlarını ve raporları sor.' },
    lists: [],
    tags: [],
  };
  const bareContent = await sendRecording(
    server, token, false, context, 'Doktoru arayıp randevu al, content kan tahlili sonuçlarını ve raporları sor.',
  );
  assert.equal(bareContent.status, 200);
  assert.equal(bareContent.body.task.notes, 'Kan tahlili sonuçlarını ve raporları sor.');
  assert.equal(bareContent.body.task.notesMode, 'replace');
  assert.match(capturedInstructions, /NEVER summarize, shorten, compress/);

  // Bare "content:" with colon
  modelTask = {
    action: 'create',
    title: 'Kapıyı kontrol et',
    content: { instruction: 'content:', mode: 'replace', text: 'Kapı kodu 1234.' },
    lists: [],
    tags: [],
  };
  const colonContent = await sendRecording(
    server, token, false, context, 'Kapıyı kontrol et, content: kapı kodu 1234.',
  );
  assert.equal(colonContent.body.task.notes, 'Kapı kodu 1234.');

  // Bare "içerik" cue
  modelTask = {
    action: 'create',
    title: 'Sunum hazırla',
    content: { instruction: 'içerik', mode: 'replace', text: 'Grafikleri güncelle ve özet slaytı ekle.' },
    lists: [],
    tags: [],
  };
  const turkishContent = await sendRecording(
    server, token, false, context, 'Sunum hazırla, içerik grafikleri güncelle ve özet slaytı ekle.',
  );
  assert.equal(turkishContent.body.task.notes, 'Grafikleri güncelle ve özet slaytı ekle.');
});
