import type { QuickNote } from './quickNotes';

export type QuickNoteSort = 'points' | 'latest';

/** Notes with equal points stay newest first. */
export function arrangeQuickNotes(notes: QuickNote[], sort: QuickNoteSort) {
  return [...notes].sort((first, second) => (
    (sort === 'points' ? (second.points ?? 0) - (first.points ?? 0) : 0) || second.createdAt - first.createdAt
  ));
}
