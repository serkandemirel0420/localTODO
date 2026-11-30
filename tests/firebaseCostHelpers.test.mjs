import assert from 'node:assert/strict';
import test from 'node:test';

import {
  computeFirebaseRetryDelayMs,
  getCoalescedBatchReason,
  isFirebaseNotFoundError,
  isNonRetryableFirebaseError,
  mergePendingTodoMutation,
  notificationLogSignature,
} from '../src/firebase/firebaseCostHelpers.ts';

const sampleTodo = {
  id: 'todo-1',
  text: 'Buy milk',
  content: '',
  done: false,
  pinned: false,
  createdAt: 1000,
  updatedAt: 1000,
  tags: [],
  filters: {
    date: null,
    dateTime: null,
    dateEnd: null,
    list: [],
    priority: [],
    repeat: [],
    reminder: [],
    habit: [],
  },
};

test('isNonRetryableFirebaseError classifies permanent Firestore errors', () => {
  assert.equal(isNonRetryableFirebaseError({ code: 'permission-denied' }), true);
  assert.equal(isNonRetryableFirebaseError({ code: 'firestore/permission-denied' }), true);
  assert.equal(isNonRetryableFirebaseError({ code: 'resource-exhausted' }), true);
  assert.equal(isNonRetryableFirebaseError({ code: 'invalid-argument' }), true);
  assert.equal(isNonRetryableFirebaseError({ code: 'unauthenticated' }), true);

  assert.equal(isNonRetryableFirebaseError({ code: 'unavailable' }), false);
  assert.equal(isNonRetryableFirebaseError({ code: 'deadline-exceeded' }), false);
  assert.equal(isNonRetryableFirebaseError({ code: 'not-found' }), false);
  assert.equal(isNonRetryableFirebaseError(new Error('network offline')), false);
});

test('isFirebaseNotFoundError matches bare and prefixed codes', () => {
  assert.equal(isFirebaseNotFoundError({ code: 'not-found' }), true);
  assert.equal(isFirebaseNotFoundError({ code: 'firestore/not-found' }), true);
  assert.equal(isFirebaseNotFoundError({ code: 'unavailable' }), false);
});

test('computeFirebaseRetryDelayMs backs off exponentially and caps at max', () => {
  assert.equal(computeFirebaseRetryDelayMs(0, 1000, 30_000), 1000);
  assert.equal(computeFirebaseRetryDelayMs(1, 1000, 30_000), 2000);
  assert.equal(computeFirebaseRetryDelayMs(4, 1000, 30_000), 16_000);
  assert.equal(computeFirebaseRetryDelayMs(5, 1000, 30_000), 30_000);
  assert.equal(computeFirebaseRetryDelayMs(20, 1000, 30_000), 30_000);
});

test('mergePendingTodoMutation coalesces upsert + patch, patch + patch, and delete transitions', () => {
  const upsert = { kind: 'upsert', reason: 'todo-upsert', todo: sampleTodo };
  const donePatch = { kind: 'patch', reason: 'todo-done', done: true, updatedAt: 2000 };
  const filtersPatch = {
    kind: 'patch',
    reason: 'todo-filters',
    filters: { ...sampleTodo.filters, priority: ['High'] },
    updatedAt: 2500,
  };
  const del = { kind: 'delete', reason: 'todo-delete' };

  const mergedUpsert = mergePendingTodoMutation(upsert, donePatch);
  assert.equal(mergedUpsert.kind, 'upsert');
  assert.equal(mergedUpsert.todo.done, true);
  assert.equal(mergedUpsert.todo.updatedAt, 2000);

  const mergedPatches = mergePendingTodoMutation(donePatch, filtersPatch);
  assert.equal(mergedPatches.kind, 'patch');
  assert.equal(mergedPatches.done, true);
  assert.deepEqual(mergedPatches.filters.priority, ['High']);
  assert.equal(mergedPatches.updatedAt, 2500);
  assert.equal(mergedPatches.reason, 'todos-batch');

  const deleted = mergePendingTodoMutation(upsert, del);
  assert.equal(deleted.kind, 'delete');

  const stalePatchAfterDelete = mergePendingTodoMutation(deleted, donePatch);
  assert.equal(stalePatchAfterDelete.kind, 'delete');

  const restored = mergePendingTodoMutation(deleted, upsert);
  assert.equal(restored.kind, 'upsert');
});

test('getCoalescedBatchReason preserves single reason and collapses mixed batches', () => {
  assert.equal(
    getCoalescedBatchReason([{ kind: 'delete', reason: 'todo-delete' }]),
    'todo-delete',
  );
  assert.equal(
    getCoalescedBatchReason([
      { kind: 'patch', reason: 'todo-done', done: true, updatedAt: 1 },
      { kind: 'patch', reason: 'todo-done', done: false, updatedAt: 2 },
    ]),
    'todo-done',
  );
  assert.equal(
    getCoalescedBatchReason([
      { kind: 'patch', reason: 'todo-done', done: true, updatedAt: 1 },
      { kind: 'delete', reason: 'todo-delete' },
    ]),
    'todos-batch',
  );
});

test('notificationLogSignature produces identical signatures for unchanged logs', () => {
  const entry = {
    id: 'req-1:100',
    requestIdentifier: 'req-1',
    receivedAt: 100,
    title: 'Drink water',
    subtitle: '',
    body: 'Routine reminder',
    todoId: 'todo-1',
  };
  assert.equal(notificationLogSignature([entry]), notificationLogSignature([{ ...entry }]));
  assert.notEqual(
    notificationLogSignature([entry]),
    notificationLogSignature([{ ...entry, receivedAt: 200 }]),
  );
});
