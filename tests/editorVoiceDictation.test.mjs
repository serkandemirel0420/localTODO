import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const app = ts.createSourceFile('App.tsx', readFileSync(new URL('../App.tsx', import.meta.url), 'utf8'),
  ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const todoApp = app.statements.find((statement) => ts.isFunctionDeclaration(statement)
  && statement.name?.text === 'TodoApp');
const recording = todoApp.body.statements.flatMap((statement) => (
  ts.isVariableStatement(statement) ? [...statement.declarationList.declarations] : []
)).find(({ name }) => name.getText(app) === 'handleVoiceRecording');
const source = ts.transpileModule(`const record = ${recording.initializer.arguments[0].getText(app)};`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText;

function createEditor({ existing = true, content = '', liveText, recordedText } = {}) {
  const connection = { url: 'https://relay.test', token: 'test-token' };
  const taskId = existing ? 'todo-42' : null;
  const draft = { title: 'Original title', content, tags: ['work'], date: ['Tomorrow'] };
  const alerts = [];
  const savedNotes = [];
  const liveOptions = [];
  const fallbackCalls = [];
  const live = { getPartial: () => '', finish: async () => liveText, close() {} };
  const voiceStatusRef = { current: 'idle' };
  const bindings = {
    voiceStatusRef,
    voiceActionRef: { current: false },
    voiceSourceRef: { current: null },
    voiceConnectionRef: { current: connection },
    voiceConnection: connection,
    voiceConnectionReady: true,
    voiceEditTodoIdRef: { current: null },
    voiceTargetRef: { current: 'title' },
    voiceSessionRef: { current: 0 },
    voiceWhisperWarmRef: { current: null },
    voiceRequestRef: { current: null },
    voiceLiveTranscribeEnabled: true,
    voiceLanguage: 'auto',
    createDrawerVisibleRef: { current: true },
    createDrawerEditingTodoIdRef: { current: taskId },
    liveVoiceRef: { current: null },
    listMenuTreeRef: { current: [] },
    customTagsRef: { current: [] },
    todosRef: { current: [] },
    collectListNodeLabels: () => [],
    normalizeTodoTags: (tags) => tags,
    startLiveVoiceTranscription: (connection, language, options) => { liveOptions.push(options); return live; },
    quickNotes: { addVoice: async (text) => { savedNotes.push(text); } },
    Keyboard: { dismiss() {} },
    PermissionsAndroid: { PERMISSIONS: { RECORD_AUDIO: 'record_audio' }, check: async () => true },
    NativeModules: { VoiceInput: {
      startStreaming: async () => {}, stop: async () => '/temp/voice.wav',
      recordingDuration: async () => 2, deleteRecording() {},
    } },
    shouldProcessVoiceRecording: () => true,
    triggerSubtleHaptic() {},
    Alert: { alert: (...args) => alerts.push(args) },
    setVoiceStatus: (status) => { voiceStatusRef.current = status; },
    setVoiceProcessingTranscript() {},
    setVoiceNote() {},
    setCreateDraftContent: (update) => { draft.content = update(draft.content); },
    fetchOpenAIVoiceTranscript: async (...args) => { fallbackCalls.push(args); return recordedText; },
    fetchOpenAIVoiceTodo: () => assert.fail('Content dictation reached the task parser'),
  };
  const record = new Function(...Object.keys(bindings), `${source}\nreturn record;`)(...Object.values(bindings));
  return { record, draft, alerts, fallbackCalls, savedNotes, liveOptions };
}

test('live mic in an existing editor appends content even if focus changes before stopping', async () => {
  const spoken = 'Başlığı değiştir. Add a tag tomorrow.';
  const editor = createEditor({ content: 'Existing notes\n', liveText: spoken });
  await editor.record('drawer', true, 'content');
  await editor.record('drawer', false, 'title');

  assert.deepEqual(editor.draft, {
    title: 'Original title', content: `Existing notes\n\n${spoken}`, tags: ['work'], date: ['Tomorrow'],
  });
  assert.deepEqual(editor.fallbackCalls, []);
  assert.deepEqual(editor.alerts, []);
});

test('a new draft with Content focus fills content via the audio fallback', async () => {
  const spoken = 'Kapı kodu 1234. Save the draft.';
  const editor = createEditor({ existing: false, liveText: null, recordedText: spoken });
  await editor.record('drawer', true, 'content');
  await editor.record('drawer', false);

  assert.deepEqual(editor.draft, { title: 'Original title', content: spoken, tags: ['work'], date: ['Tomorrow'] });
  assert.equal(editor.fallbackCalls.length, 1);
  assert.equal(editor.fallbackCalls[0][1], '/temp/voice.wav');
  assert.deepEqual(editor.alerts, []);
});

for (const [name, live, recorded] of [['live', true, false], ['audio fallback', false, true]]) {
  test(`a quick note saves the exact ${name} words without parsing or touching an open draft`, async () => {
    const spoken = 'Yarın saat dokuzda bankayı ara, öncelik yüksek. Search for milk.';
    const editor = createEditor({ liveText: live ? spoken : null, recordedText: recorded ? spoken : undefined });
    await editor.record('navigation', true, 'quick-note');
    await editor.record('navigation', false);

    assert.deepEqual(editor.savedNotes, [spoken]);
    assert.deepEqual(editor.liveOptions, [undefined]);
    assert.deepEqual(editor.draft, { title: 'Original title', content: '', tags: ['work'], date: ['Tomorrow'] });
    assert.deepEqual(editor.alerts, []);
  });
}

test('a quick note with no recognized speech saves nothing', async () => {
  const editor = createEditor({ liveText: null, recordedText: ' ' });
  await editor.record('navigation', true, 'quick-note');
  await editor.record('navigation', false);

  assert.deepEqual(editor.savedNotes, []);
  assert.equal(editor.alerts.length, 1);
});
