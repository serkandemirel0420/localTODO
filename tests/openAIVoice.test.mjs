import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { parseOfflineVoiceCommand } from '../src/voiceTodo.ts';
import { createVoiceRelay, createVoiceRelayHandler } from '../server/voiceRelay.mjs';
import { decodeOpenAIVoiceResult, matchVoiceTask, resolveSpokenReminderDate, validateVoiceConnection } from '../src/openAIVoice.ts';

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

async function sendRecording(server, accessToken = token, firebase = false, voiceContext = context) {
  const form = new FormData();
  form.set('context', JSON.stringify(voiceContext));
  form.set('audio', new Blob([new Uint8Array(100)], { type: 'audio/wav' }), 'recording.wav');
  const body = new Response(form);
  const bytes = Buffer.from(await body.arrayBuffer());
  const request = Readable.from(firebase ? [] : [bytes]);
  if (firebase) request.rawBody = bytes;
  request.method = 'POST';
  request.url = firebase ? '/' : '/voice';
  request.headers = {
    authorization: `Bearer ${accessToken}`,
    'content-type': body.headers.get('content-type'),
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


test('fills a clearly spoken tomorrow when the model misses it', async () => {
  const server = createVoiceRelay({
    apiKey: 'test-key', accessToken: token,
    fetchOpenAI: async (url) => url.endsWith('/audio/transcriptions')
      ? Response.json({ text: 'Yarın halıları ser.' })
      : Response.json({ status: 'completed', output: [{ type: 'message', content: [{
          type: 'output_text', text: JSON.stringify({ ...task, title: 'Yarın halıları ser', date: null }),
        }] }] }),
  });
  const result = await sendRecording(server);
  assert.equal(result.body.task.title, 'halıları ser');
  assert.equal(result.body.task.date, '2026-11-29');
});


test('uses a requested routine interval even when the model chooses a repeating reminder', async () => {
  const server = createVoiceRelay({
    apiKey: 'test-key', accessToken: token,
    fetchOpenAI: async (url) => url.endsWith('/audio/transcriptions')
      ? Response.json({ text: 'Su iç, her üç saatte bir, rutin.' })
      : Response.json({ status: 'completed', output: [{ type: 'message', content: [{
          type: 'output_text', text: JSON.stringify({ ...task, title: 'Su iç', habit: null, repeat: 'daily', time: null }),
        }] }] }),
  });
  const result = await sendRecording(server);
  assert.equal(result.body.task.habit, '3h');
  assert.equal(result.body.task.repeat, null);
});
test('uses the existing four-hour default when routine has no interval', async () => {
  const server = createVoiceRelay({
    apiKey: 'test-key', accessToken: token,
    fetchOpenAI: async (url) => url.endsWith('/audio/transcriptions')
      ? Response.json({ text: 'Drink water, routine.' })
      : Response.json({ status: 'completed', output: [{ type: 'message', content: [{
          type: 'output_text', text: JSON.stringify({ ...task, title: 'Drink water', habit: null, repeat: null, time: null }),
        }] }] }),
  });
  const result = await sendRecording(server);
  assert.equal(result.body.task.habit, '4h');
  assert.match(result.body.task.note, /4 hours/);
});
