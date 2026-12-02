import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import ts from 'typescript';

const requirePackage = createRequire(import.meta.url);

const createStore = () => {
  let saved;
  const storage = {
    getItem: async () => saved,
    setItem: async (_key, value) => { saved = value; },
  };
  const modules = new Map();
  function load(path) {
    if (modules.has(path)) return modules.get(path);
    const exports = {};
    modules.set(path, exports);
    const code = ts.transpileModule(readFileSync(path, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText;
    new Function('require', 'exports', code)((id) => {
      if (id === '@react-native-async-storage/async-storage') return storage;
      return id.startsWith('.') ? load(resolve(dirname(path), `${id}.ts`)) : requirePackage(id);
    }, exports);
    return exports;
  }

  return load(resolve('src/storage/appSettingsStore.ts')).appSettingsStore;
};

test('saving more view changes reuses history and persists a new history when it changes', async () => {
  const store = createStore();
  const initial = await store.load();
  let snapshotReads = 0;
  const historyEntry = {
    id: 1,
    label: 'Edit "quoted" item',
    snapshot: { ...initial, get todos() { snapshotReads += 1; return []; } },
  };
  const history = { redo: [], undo: [historyEntry] };
  await store.save({ ...initial, history, collapsedTodoGroupIds: ['group-list-42'] });
  const readsAfterFirstSave = snapshotReads;
  assert.ok(readsAfterFirstSave > 0);

  await store.save({ ...initial, history, collapsedTodoGroupIds: ['group-list-200'] });
  assert.equal(snapshotReads, readsAfterFirstSave);
  const reloaded = await store.load();
  assert.deepEqual(reloaded.collapsedTodoGroupIds, ['group-list-200']);
  assert.equal(reloaded.history.undo[0].label, historyEntry.label);

  await store.save({ ...reloaded, history: { redo: [historyEntry], undo: [] } });
  assert.equal(snapshotReads, readsAfterFirstSave);
  const moved = await store.load();
  assert.deepEqual(moved.history.undo, []);
  assert.equal(moved.history.redo[0].label, historyEntry.label);
});
