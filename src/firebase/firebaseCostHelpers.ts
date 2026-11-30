import type { NotificationLogEntry } from '../storage/notificationLogStore';
import type { Todo } from '../todos';

export const FIREBASE_MAX_WRITE_RETRY_ATTEMPTS = 6;
export const FIREBASE_MAX_PULL_RETRY_ATTEMPTS = 5;
export const FIREBASE_TODO_WRITE_COALESCE_MS = 500;
export const FIREBASE_NOTIFICATION_LOG_COALESCE_MS = 1200;
export const FIREBASE_BACKGROUND_PAUSE_MS = 60_000;

const NON_RETRYABLE_FIRESTORE_CODES = new Set([
  'permission-denied',
  'unauthenticated',
  'invalid-argument',
  'failed-precondition',
  'out-of-range',
  'unimplemented',
  'data-loss',
  'resource-exhausted',
]);

export const getFirebaseErrorCode = (error: unknown): string => {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return '';
  }

  const raw = String((error as { code?: unknown }).code ?? '')
    .trim()
    .toLowerCase();

  return raw.includes('/') ? raw.slice(raw.lastIndexOf('/') + 1) : raw;
};

export const isNonRetryableFirebaseError = (error: unknown): boolean => (
  NON_RETRYABLE_FIRESTORE_CODES.has(getFirebaseErrorCode(error))
);

export const isFirebaseNotFoundError = (error: unknown): boolean => (
  getFirebaseErrorCode(error) === 'not-found'
);

export const computeFirebaseRetryDelayMs = (
  attempt: number,
  baseDelayMs = 1000,
  maxDelayMs = 30_000,
): number => {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  return Math.min(maxDelayMs, baseDelayMs * (2 ** Math.min(safeAttempt, 6)));
};

export type PendingTodoMutation =
  | {
      kind: 'upsert';
      reason: 'todo-upsert' | 'todos-upsert-many';
      todo: Todo;
    }
  | {
      kind: 'delete';
      reason: 'todo-delete';
    }
  | {
      done?: boolean;
      filters?: Todo['filters'];
      kind: 'patch';
      reason: 'todo-done' | 'todo-filters' | 'todos-batch';
      updatedAt: number;
    };

export const mergePendingTodoMutation = (
  current: PendingTodoMutation | undefined,
  incoming: PendingTodoMutation,
): PendingTodoMutation => {
  if (!current) {
    return incoming;
  }

  if (incoming.kind === 'delete' || incoming.kind === 'upsert') {
    return incoming;
  }

  // incoming.kind === 'patch'
  if (current.kind === 'upsert') {
    const nextTodo: Todo = {
      ...current.todo,
      ...(incoming.done !== undefined ? { done: incoming.done } : {}),
      ...(incoming.filters !== undefined ? { filters: incoming.filters } : {}),
      updatedAt: Math.max(current.todo.updatedAt, incoming.updatedAt),
    };
    return {
      kind: 'upsert',
      reason: current.reason,
      todo: nextTodo,
    };
  }

  if (current.kind === 'patch') {
    return {
      done: incoming.done !== undefined ? incoming.done : current.done,
      filters: incoming.filters !== undefined ? incoming.filters : current.filters,
      kind: 'patch',
      reason: current.reason === incoming.reason ? current.reason : 'todos-batch',
      updatedAt: Math.max(current.updatedAt, incoming.updatedAt),
    };
  }

  // current.kind === 'delete' followed by a stale patch: delete still wins
  return current;
};

export const getCoalescedBatchReason = (
  mutations: readonly PendingTodoMutation[],
): string => {
  if (mutations.length === 0) {
    return 'todos-batch';
  }
  if (mutations.length === 1) {
    return mutations[0].reason;
  }

  const firstReason = mutations[0].reason;
  if (mutations.every((mutation) => mutation.reason === firstReason)) {
    return firstReason;
  }

  return 'todos-batch';
};

export const notificationLogSignature = (
  entries: readonly NotificationLogEntry[],
): string => JSON.stringify(entries);
