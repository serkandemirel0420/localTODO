import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as jsxRuntime from 'react/jsx-runtime';
import ts from 'typescript';

const source = readFileSync(new URL('../src/todoListRows.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const rowModule = { exports: {} };
new Function('require', 'exports', code)(
  (name) => name === 'react-native' ? { StyleSheet: { hairlineWidth: 1 } } : {},
  rowModule.exports,
);
const {
  createTodoSectionExpansionStore,
  flattenTodoListRows,
} = rowModule.exports;

test('section changes publish the latest snapshot synchronously and stop after unsubscribe', () => {
  const store = createTodoSectionExpansionStore();
  const original = store.getSnapshot();
  const snapshots = [];
  const unsubscribe = store.subscribe(() => snapshots.push([...store.getSnapshot()]));
  store.update((current) => new Set([...current, 'health']));
  store.update((current) => new Set([...current, 'finance']));
  store.update((current) => current);
  unsubscribe();
  store.update(new Set());
  assert.deepEqual([...original], []);
  assert.deepEqual(snapshots, [['health'], ['health', 'finance']]);
});

test('toggling a Lists section keeps every header and reuses its individual task rows', () => {
  const section = (id, label, todos) => ({ type: 'section', id, label, count: todos.length, todos });
  const financeTodos = Array.from({ length: 42 }, (_, index) => ({
    id: `bill-${index}`,
  }));
  const rows = [
    section('pinned', 'Pinned', [{ id: 'pin' }]),
    section('group-list-Finance', 'Finance', financeTodos),
    section('group-list-Archive', 'Archive', []),
    { type: 'todo', id: 'standalone', todo: { id: 'standalone' } },
  ];

  const expanded = flattenTodoListRows(rows, new Set());
  const collapsed = flattenTodoListRows(rows, new Set(['group-list-Finance']));
  const reopened = flattenTodoListRows(rows, new Set());
  const expandedHeaders = expanded.filter((row) => row.type === 'sectionHeader');
  const collapsedHeaders = collapsed.filter((row) => row.type === 'sectionHeader');
  const [pinned, finance, archive] = expandedHeaders;

  assert.deepEqual(expandedHeaders.map(({ id, label, gapBefore }) => ({ id, label, gapBefore })), [
    { id: 'pinned', label: 'Pinned', gapBefore: false },
    { id: 'group-list-Finance', label: 'Finance', gapBefore: true },
    { id: 'group-list-Archive', label: 'Archive', gapBefore: true },
  ]);
  assert.deepEqual(collapsedHeaders[1], { ...finance, isCollapsed: true });
  assert.strictEqual(collapsedHeaders[0], pinned);
  assert.strictEqual(collapsedHeaders[2], archive);
  assert.equal(collapsed.some((row) => row.sectionLabel === 'Finance'), false);
  const taskRows = expanded.filter((row) => row.type === 'groupedTodo' && row.sectionLabel === 'Finance');
  assert.deepEqual(taskRows.map(({ todo }) => todo), financeTodos);
  assert.equal(taskRows.filter(({ isFirstInSection }) => isFirstInSection).length, 1);
  assert.equal(taskRows.filter(({ isLastInSection }) => isLastInSection).length, 1);
  assert.equal(reopened.length, expanded.length);
  reopened.forEach((row, index) => assert.strictEqual(row, expanded[index]));
});

test('warmed and active preset views reuse sorted todos and list rows for equivalent filters', () => {
  const app = ts.createSourceFile(
    'App.tsx', readFileSync(new URL('../App.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true,
  );
  const declaration = app.statements.flatMap((statement) => (
    ts.isVariableStatement(statement) ? [...statement.declarationList.declarations] : []
  )).find(({ name }) => name.getText(app) === 'createTodoListViewCache');
  assert.ok(declaration);
  const compiled = ts.transpileModule(`const ${declaration.getText(app)};`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  let matches = 0;
  let layouts = 0;
  const createCache = new Function(
    'createTodoSortComparator', 'prepareTodoFilterMatch', 'todoMatchesPreparedFilters',
    'buildTodoListRows', 'QUICK_PRESET_NAV_MAX_SLOT_COUNT', `${compiled}\nreturn createTodoListViewCache;`,
  )(
    () => (a, b) => a.id.localeCompare(b.id),
    (filters) => filters,
    (todo, filters) => { matches += 1; return !filters.list.length || filters.list.includes(todo.list); },
    (sorted) => { layouts += 1; return [...sorted]; },
    12,
  );
  const getView = createCache([
    { id: 'b', list: 'Health' }, { id: 'a', list: 'Other' }, { id: 'c', list: 'Health', done: true },
  ], [], true, 'exact', new Date(2026, 11, 2));
  const options = { groupMode: 'list', sortMode: 'date', orderedLabels: ['Health', 'Other'],
    selectedListScope: ['Health'], useSubsection: false, seedLabels: ['Health'] };
  const warm = getView({ list: ['Health'] }, { list: [] }, { list: [] }, options);
  const warmRows = warm.getRows();
  const active = getView({ list: ['Health'] }, { list: [] }, { list: [] }, { ...options, seedLabels: ['Health'] });
  assert.strictEqual(active, warm);
  assert.strictEqual(active.getRows(), warmRows);
  assert.deepEqual(active.sorted.map(({ id }) => id), ['b']);
  assert.equal(matches, 2);
  assert.equal(layouts, 1);

  const other = getView({ list: ['Other'] }, { list: [] }, { list: [] }, options);
  assert.deepEqual(other.sorted.map(({ id }) => id), ['a']);
  assert.notStrictEqual(other.getRows(), warmRows);
});

test('the title and its parent views keep the same styles when a section expands', () => {
  const app = ts.createSourceFile(
    'App.tsx',
    readFileSync(new URL('../App.tsx', import.meta.url), 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const component = app.statements.find((statement) => (
    ts.isFunctionDeclaration(statement) && statement.name?.text === 'SectionHeaderCard'
  ));
  assert.ok(component);
  const compiled = ts.transpileModule(`export ${component.getText(app)}`, {
    fileName: 'SectionHeaderCard.tsx',
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const exports = {};
  const styles = new Proxy({}, { get: (_target, name) => name });
  new Function('require', 'exports', 'View', 'Pressable', 'Text', 'Ionicons', 'styles', 'THEME_TEXT_SECONDARY', 'Platform', compiled)(
    () => jsxRuntime, exports, 'View', 'Pressable', 'Text', 'Ionicons', styles, '#000', { OS: 'android' },
  );

  const props = { title: 'Finance', count: 0, emptyText: 'No items', onPress() {} };
  const collapsed = exports.SectionHeaderCard({ ...props, isExpanded: false });
  const expanded = exports.SectionHeaderCard({ ...props, isExpanded: true });
  const [collapsedRow] = collapsed.props.children;
  const [expandedRow, emptyBody] = expanded.props.children;
  const [collapsedBackground, collapsedButton] = collapsedRow.props.children;
  const [expandedBackground, expandedButton] = expandedRow.props.children;

  assert.deepEqual(collapsed.props.style, expanded.props.style);
  assert.deepEqual(collapsedRow.props.style, expandedRow.props.style);
  assert.notEqual(collapsedBackground.key, expandedBackground.key);
  assert.deepEqual(collapsedButton.props.style, expandedButton.props.style);
  assert.deepEqual(collapsedButton.props.children[1], expandedButton.props.children[1]);
  assert.equal(emptyBody.props.children.props.children, 'No items');
});
