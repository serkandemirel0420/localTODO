import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('../src/quickMenuShortcut.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const { exports } = { exports: {} };
new Function('exports', code)(exports);
const { createQuickMenuShortcut } = exports;

test('two quick Space presses consume the shortcut and keep the cursor in place', () => {
  const shortcut = createQuickMenuShortcut();
  assert.equal(shortcut.change('buy milk', 'buy  milk', 3, 100), null);
  assert.deepEqual(shortcut.change('buy  milk', 'buy   milk', 4, 230), {
    cursor: 3,
    text: 'buy milk',
  });
});

test('the second press can arrive as a mobile keyboard period replacement', () => {
  const shortcut = createQuickMenuShortcut();
  shortcut.change('milk', 'milk ', 5, 100);
  assert.deepEqual(shortcut.change('milk ', 'milk. ', 6, 180), { cursor: 4, text: 'milk' });
});

test('a single paste, spaced-out presses, and pressing after existing whitespace stay as text', () => {
  const shortcut = createQuickMenuShortcut();
  assert.equal(shortcut.change('', '  ', 0, 100), null);
  assert.equal(shortcut.change('  ', '   ', 2, 180), null);
  assert.equal(shortcut.change('   ', '    ', 3, 900), null);
  shortcut.reset();
  assert.equal(shortcut.change('    ', '     ', 4, 920), null);
});

test('another edit interrupts the space press sequence', () => {
  const shortcut = createQuickMenuShortcut();
  shortcut.change('', ' ', 0, 100);
  shortcut.change(' ', ' a', 1, 140);
  assert.equal(shortcut.change(' a', ' a ', 2, 180), null);
});
