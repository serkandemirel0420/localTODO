import assert from 'node:assert/strict';
import test from 'node:test';
import { arrangeQuickNotes } from '../src/quickNotesList.ts';

const note = (id, createdAt, points) => ({ id, text: id, source: 'voice', createdAt, ...(points && { points }) });
const ids = (notes) => notes.map(({ id }) => id);

test('quick notes sort by points, then newest first, or only by date', () => {
  const notes = [note('old', 1), note('best', 2, 5), note('new', 4), note('good', 3, 1)];
  assert.deepEqual(ids(arrangeQuickNotes(notes, 'points')), ['best', 'good', 'new', 'old']);
  assert.deepEqual(ids(arrangeQuickNotes(notes, 'latest')), ['new', 'good', 'best', 'old']);
});
