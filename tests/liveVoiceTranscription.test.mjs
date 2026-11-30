import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

const nativeModule = 'data:text/javascript,export const DeviceEventEmitter = { addListener: (...a) => globalThis.testVoiceEmitter.addListener(...a) }';
const hook = registerHooks({
  resolve(specifier, context, next) {
    return specifier === 'react-native' ? { url: nativeModule, shortCircuit: true } : next(specifier, context);
  },
});

const originalWebSocket = globalThis.WebSocket;
const voiceModulePromise = import('../src/liveVoiceTranscription.ts');

test.after(() => {
  hook.deregister();
  delete globalThis.testVoiceEmitter;
  globalThis.WebSocket = originalWebSocket;
});

function setupVoiceEnv(t, fetchImpl) {
  let onAudio = null;
  let socket;
  const sent = [];
  const rawSent = [];
  let wsInit;
  t.mock.method(globalThis, 'fetch', fetchImpl ?? (async () => Response.json({
    value: 'ephemeral-test', session: { type: 'transcription' },
  })));
  globalThis.WebSocket = class {
    constructor(url, protocols, options) {
      socket = this;
      wsInit = { url, protocols, options };
    }
    send(data) {
      rawSent.push(data);
      if (typeof data === 'string' && data.startsWith('{')) sent.push(JSON.parse(data));
    }
    close() { this.closed = true; }
  };
  globalThis.testVoiceEmitter = {
    addListener(_event, listener) {
      onAudio = listener;
      return { remove() { onAudio = null; } };
    },
  };
  return {
    emitAudio: (chunk) => onAudio?.(chunk),
    getOnAudio: () => onAudio,
    getSocket: () => socket,
    getWsInit: () => wsInit,
    rawSent,
    sent,
  };
}

test('streams queued and live audio, emits partial text and commits exactly once on release', async (t) => {
  const env = setupVoiceEnv(t);
  const { startLiveVoiceTranscription } = await voiceModulePromise;
  const voice = startLiveVoiceTranscription({ url: 'https://relay.test', token: 'test-token' }, 'tr');
  t.after(() => voice.close());
  env.emitAudio({ id: voice.id, audio: 'first' });
  env.emitAudio({ id: 'other', audio: 'ignored' });
  await new Promise((resolve) => setImmediate(resolve));
  const socket = env.getSocket();
  socket.onopen();
  socket.onmessage({ data: JSON.stringify({ type: 'session.updated' }) });
  assert.equal(voice.getSnapshot().status, 'live');
  env.emitAudio({ id: voice.id, audio: 'second' });
  let partial;
  voice.subscribe(() => { partial = voice.getPartial(); });
  socket.onmessage({ data: JSON.stringify({ type: 'conversation.item.input_audio_transcription.delta', delta: 'Merhaba' }) });
  assert.equal(partial, 'Merhaba');
  const final = voice.finish();
  socket.onmessage({ data: JSON.stringify({
    type: 'conversation.item.input_audio_transcription.completed', transcript: 'Merhaba dünya',
  }) });
  assert.equal(await final, 'Merhaba dünya');
  assert.deepEqual(env.sent, [
    { type: 'session.update', session: { type: 'transcription' } },
    { type: 'input_audio_buffer.append', audio: 'first' },
    { type: 'input_audio_buffer.append', audio: 'second' },
    { type: 'input_audio_buffer.commit' },
  ]);
  assert.equal(env.getOnAudio(), null);
  assert.equal(socket.closed, true);
});

test('keeps streaming across multiple item_id segments and mid-speech completed events', async (t) => {
  const env = setupVoiceEnv(t);
  const { startLiveVoiceTranscription } = await voiceModulePromise;
  const voice = startLiveVoiceTranscription({ url: 'https://relay.test', token: 'test-token' }, 'auto');
  t.after(() => voice.close());
  await new Promise((resolve) => setImmediate(resolve));
  const socket = env.getSocket();
  socket.onopen();
  socket.onmessage({ data: JSON.stringify({ type: 'session.updated' }) });
  let observedLevel = 0;
  let snapshotNotifications = 0;
  voice.subscribe(() => { snapshotNotifications += 1; });
  voice.subscribeLevel((next) => { observedLevel = next; });
  env.emitAudio({ id: voice.id, audio: 'chunk-1', level: 0.6 });
  assert.equal(voice.getLevel(), 0.6);
  assert.equal(observedLevel, 0.6);
  assert.equal(snapshotNotifications, 0);

  socket.onmessage({ data: JSON.stringify({
    type: 'conversation.item.input_audio_transcription.delta', item_id: 'item_1', delta: 'Yarın süt al',
  }) });
  socket.onmessage({ data: JSON.stringify({
    type: 'conversation.item.input_audio_transcription.completed', item_id: 'item_1', transcript: 'Yarın süt al.',
  }) });
  assert.equal(socket.closed, undefined);
  assert.equal(voice.getSnapshot().status, 'live');
  assert.equal(voice.getSnapshot().settled, 'Yarın süt al.');

  socket.onmessage({ data: JSON.stringify({
    type: 'conversation.item.input_audio_transcription.delta', item_id: 'item_2', delta: 'Hayır süt değil',
  }) });
  socket.onmessage({ data: JSON.stringify({
    type: 'conversation.item.input_audio_transcription.delta', item_id: 'item_2', delta: ' yumurta al',
  }) });
  assert.equal(voice.getPartial(), 'Yarın süt al. Hayır süt değil yumurta al');

  const final = voice.finish();
  assert.equal(voice.getSnapshot().status, 'committing');
  socket.onmessage({ data: JSON.stringify({
    type: 'conversation.item.input_audio_transcription.completed', item_id: 'item_2', transcript: 'Hayır süt değil yumurta al.',
  }) });
  assert.equal(await final, 'Yarın süt al. Hayır süt değil yumurta al.');
  assert.equal(socket.closed, true);
});

test('transitions to fallback status on socket error and resolves finish to null for WAV upload', async (t) => {
  let receivedBody = null;
  const env = setupVoiceEnv(t, async (_url, init) => {
    receivedBody = init.body ? JSON.parse(init.body) : null;
    return Response.json({ value: 'ephemeral-test', session: { type: 'transcription' } });
  });
  const { startLiveVoiceTranscription } = await voiceModulePromise;
  const voice = startLiveVoiceTranscription(
    { url: 'https://relay.test', token: 'test-token' },
    'auto',
    { lists: ['Groceries'], knownTags: ['hypnosis'] },
  );
  t.after(() => voice.close());
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(receivedBody, { lists: ['Groceries'], knownTags: ['hypnosis'] });
  const socket = env.getSocket();
  socket.onerror();
  assert.equal(voice.getSnapshot().status, 'fallback');
  assert.equal(await voice.finish(), null);
  assert.equal(voice.getSnapshot().status, 'closed');
});

test('formatLiveTranscriptDisplay cleans hesitation ellipses and emphasizes the latest tail without truncating', async () => {
  const { formatLiveTranscriptDisplay } = await voiceModulePromise;
  const short = formatLiveTranscriptDisplay('Yarın ... süt al...');
  assert.equal(short.full, 'Yarın süt al');
  assert.equal(short.leading, '');
  assert.equal(short.recent, 'Yarın süt al');

  const long = formatLiveTranscriptDisplay(
    'Marketten süt peynir zeytin ekmek yumurta ve domates al … hayır domates değil salatalık al, öncelik yüksek',
  );
  assert.equal(long.full.includes('...'), false);
  assert.equal(long.full.includes('…'), false);
  assert.equal(`${long.leading} ${long.recent}`, long.full);
  assert.match(long.recent, /salatalık al, öncelik yüksek$/);
});

test('streams binary PCM to Soniox stt-rt-v6, tracks final/non-final tokens, and finalizes on empty frame', async (t) => {
  const sonioxConfig = {
    model: 'stt-rt-v6',
    audio_format: 'pcm_s16le',
    sample_rate: 24000,
    num_channels: 1,
    language_hints: ['tr', 'en'],
  };
  const env = setupVoiceEnv(t, async () => Response.json({
    provider: 'soniox',
    value: 'snx_temp_secret',
    url: 'wss://stt-rt.soniox.com/transcribe-websocket',
    config: sonioxConfig,
  }));
  const { startLiveVoiceTranscription, base64ToBytes } = await voiceModulePromise;
  assert.deepEqual(Array.from(base64ToBytes('AQIDBA==')), [1, 2, 3, 4]);

  const voice = startLiveVoiceTranscription({ url: 'https://relay.test', token: 'test-token' }, 'auto');
  t.after(() => voice.close());
  env.emitAudio({ id: voice.id, audio: 'AQIDBA==' });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(env.getWsInit().url, 'wss://stt-rt.soniox.com/transcribe-websocket');
  assert.deepEqual(env.getWsInit().options, { headers: { Authorization: 'Bearer snx_temp_secret' } });

  const socket = env.getSocket();
  socket.onopen();
  assert.equal(voice.getSnapshot().status, 'live');
  env.emitAudio({ id: voice.id, audio: 'BQYHCA==' });

  socket.onmessage({ data: JSON.stringify({
    tokens: [
      { text: 'Bugün', is_final: true },
      { text: ' ve', is_final: true },
      { text: ' yarın', is_final: false },
    ],
    error_code: null,
    error_message: null,
  }) });
  assert.equal(voice.getSnapshot().provider, 'soniox');
  assert.equal(voice.getSnapshot().settled, 'Bugün ve');
  assert.equal(voice.getSnapshot().active, 'yarın');
  assert.equal(voice.getPartial(), 'Bugün ve yarın');

  const finalPromise = voice.finish();
  assert.equal(voice.getSnapshot().status, 'committing');
  socket.onmessage({ data: JSON.stringify({
    tokens: [
      { text: ' yarın', is_final: true },
      { text: ' süt al', is_final: true },
      { text: '<end>', is_final: true },
    ],
    finished: true,
  }) });
  assert.equal(await finalPromise, 'Bugün ve yarın süt al');
  assert.equal(socket.closed, true);

  assert.deepEqual(JSON.parse(env.rawSent[0]), sonioxConfig);
  assert.deepEqual(Array.from(env.rawSent[1]), [1, 2, 3, 4]);
  assert.deepEqual(Array.from(env.rawSent[2]), [5, 6, 7, 8]);
  assert.equal(env.rawSent[3], '');
});

test('falls back cleanly when Soniox returns an error frame', async (t) => {
  const env = setupVoiceEnv(t, async () => Response.json({
    provider: 'soniox',
    value: 'snx_temp_bad',
    url: 'wss://stt-rt.soniox.com/transcribe-websocket',
    config: { model: 'stt-rt-v6' },
  }));
  const { startLiveVoiceTranscription } = await voiceModulePromise;
  const voice = startLiveVoiceTranscription({ url: 'https://relay.test', token: 'test-token' }, 'tr');
  t.after(() => voice.close());
  await new Promise((resolve) => setImmediate(resolve));
  const socket = env.getSocket();
  socket.onopen();
  socket.onmessage({ data: JSON.stringify({ error_code: 401, error_type: 'unauthenticated', error_message: 'Bad key' }) });
  assert.equal(voice.getSnapshot().status, 'fallback');
  assert.equal(await voice.finish(), null);
});
