import {
  collection,
  deleteField,
  doc,
  FieldPath,
  getDoc,
  getDocFromServer,
  getDocs,
  increment,
  onSnapshot,
  setDoc,
  writeBatch,
  type DocumentData,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';

import {
  cloneTodo,
  normalizeTodo,
  type Todo,
} from '../todos';
import {
  cleanDevTestListMenuTree,
  countDevTestListMenuNodes,
  isDevTestMenuPreset,
  isDevTestTodo,
} from '../dev/seedTestTodos';
import {
  normalizeAppSettings,
  type AppSettings,
} from '../storage/appSettingsStore';
import {
  normalizeNotificationLogEntries,
  type NotificationLogEntry,
} from '../storage/notificationLogStore';
import {
  getLocalTodoFirebaseDataUserId,
  getLocalTodoFirestore,
  hasLocalTodoFirebaseDataUserId,
  isFirebaseConfigured,
} from './localTodoFirebase';
import {
  loadFirebaseSyncMeta,
  markLocalFirebaseChange,
  markRemoteFirebaseRead,
  markRemoteFirebaseWrite,
} from './firebaseSyncMetaStore';
import {
  computeFirebaseRetryDelayMs,
  FIREBASE_MAX_PULL_RETRY_ATTEMPTS,
  FIREBASE_MAX_WRITE_RETRY_ATTEMPTS,
  FIREBASE_NOTIFICATION_LOG_COALESCE_MS,
  FIREBASE_TODO_WRITE_COALESCE_MS,
  getCoalescedBatchReason,
  isFirebaseNotFoundError,
  isNonRetryableFirebaseError,
  mergePendingTodoMutation,
  notificationLogSignature,
  type PendingTodoMutation,
} from './firebaseCostHelpers';

const FIREBASE_SCHEMA_VERSION = 2;
const FIREBASE_WRITE_RETRY_BASE_DELAY_MS = 1000;
const FIREBASE_WRITE_RETRY_MAX_DELAY_MS = 30000;
const FIREBASE_PULL_RETRY_BASE_DELAY_MS = 5000;
const FIREBASE_PULL_RETRY_MAX_DELAY_MS = 60000;

type FirebaseRemoteMeta = {
  reason: string | null;
  schemaVersion: number;
  todoRevision: number;
  updatedAt: number;
};

export type FirebaseAppDataSnapshot = {
  notificationLogEntries: NotificationLogEntry[];
  settings: AppSettings;
  todos: Todo[];
};

export type FirebaseAppDataSyncResult =
  | {
      status: 'disabled';
    }
  | {
      firebaseUserId: string;
      remoteUpdatedAt: number;
      reason: 'local-pending' | 'remote-unchanged';
      status: 'skipped';
    }
  | {
      firebaseUserId: string;
      remoteUpdatedAt: number;
      snapshot: FirebaseAppDataSnapshot;
      status: 'loaded-remote' | 'uploaded-local';
    };

export type FirebaseSettingsPullResult =
  | {
      reason: 'firebase-disabled' | 'no-remote-settings';
      status: 'skipped';
    }
  | {
      firebaseUserId: string;
      savedAt: number;
      settings: AppSettings;
      status: 'loaded-remote';
    };

export type FirebaseTodosPullResult =
  | {
      reason?: 'local-pending' | 'no-remote-data';
      status: 'skipped';
    }
  | {
      firebaseUserId: string;
      remoteUpdatedAt: number;
      status: 'loaded-remote';
      todos: Todo[];
    };

let firebaseWriteQueue = Promise.resolve();
let firebaseWritesEnabled = false;
let lastKnownNotificationLogSignature: string | null = null;
let pendingTodoMutations = new Map<string, PendingTodoMutation>();
let pendingTodoFlushTimer: ReturnType<typeof setTimeout> | null = null;
let pendingTodoLocalChangePromise: Promise<{ lastLocalChangeAt: number }> | null = null;
let pendingTodoFlushResolvers: Array<() => void> = [];
let pendingNotificationLogEntries: NotificationLogEntry[] | null = null;
let pendingNotificationLogSignature: string | null = null;
let pendingNotificationLogFlushTimer: ReturnType<typeof setTimeout> | null = null;
let pendingNotificationLogLocalChangePromise: Promise<{ lastLocalChangeAt: number }> | null = null;
let pendingNotificationLogFlushResolvers: Array<() => void> = [];

const waitForFirebaseWriteRetry = (attempt: number) => (
  new Promise((resolve) => {
    const delay = computeFirebaseRetryDelayMs(
      attempt,
      FIREBASE_WRITE_RETRY_BASE_DELAY_MS,
      FIREBASE_WRITE_RETRY_MAX_DELAY_MS,
    );

    setTimeout(resolve, delay);
  })
);

const runFirebaseWriteUntilSynced = async (write: () => Promise<void>) => {
  let attempt = 0;

  for (;;) {
    try {
      await write();
      return;
    } catch (error) {
      if (
        isNonRetryableFirebaseError(error) ||
        attempt >= FIREBASE_MAX_WRITE_RETRY_ATTEMPTS
      ) {
        throw error;
      }

      await waitForFirebaseWriteRetry(attempt);
      attempt += 1;
    }
  }
};

const toFirestoreJson = <T,>(value: T): T => (
  JSON.parse(JSON.stringify(value)) as T
);

const firebaseHistoryEntryHasDevTestData = (entry: AppSettings['history']['undo'][number]) => (
  entry.snapshot.todos.some(isDevTestTodo) ||
  entry.snapshot.deletedTodos.some(isDevTestTodo) ||
  entry.snapshot.menuPresets.some(isDevTestMenuPreset) ||
  countDevTestListMenuNodes(entry.snapshot.listMenuTree) > 0
);

const sanitizeFirebaseSettings = (settings: AppSettings) => {
  const normalized = normalizeAppSettings(settings);

  return {
    ...normalized,
    deletedTodos: normalized.deletedTodos.filter((todo) => !isDevTestTodo(todo)),
    history: {
      redo: normalized.history.redo.filter((entry) => !firebaseHistoryEntryHasDevTestData(entry)),
      undo: normalized.history.undo.filter((entry) => !firebaseHistoryEntryHasDevTestData(entry)),
    },
    listMenuTree: cleanDevTestListMenuTree(normalized.listMenuTree),
    menuPresets: normalized.menuPresets.filter((preset) => !isDevTestMenuPreset(preset)),
  };
};

const createFirebaseSettingsDocument = (
  settings: AppSettings,
  settingsUpdatedAt = Date.now(),
) => ({
  ...toFirestoreJson(sanitizeFirebaseSettings(settings)),
  schemaVersion: FIREBASE_SCHEMA_VERSION,
  settingsUpdatedAt,
  settingsUpdatedAtIso: new Date(settingsUpdatedAt).toISOString(),
});

const sanitizeFirebaseTodos = (todos: Todo[]) => (
  todos.filter((todo) => !isDevTestTodo(todo))
);

const todoDocumentId = (id: string) => encodeURIComponent(id);

const userDocRef = (database: Firestore, userId: string) =>
  doc(database, 'users', userId);

const todosCollectionRef = (database: Firestore, userId: string) =>
  collection(userDocRef(database, userId), 'todos');

const metaDocRef = (database: Firestore, userId: string, id: string) =>
  doc(userDocRef(database, userId), 'meta', id);

const syncMetaDocRef = (database: Firestore, userId: string) =>
  metaDocRef(database, userId, 'sync');

const settingsDocRef = (database: Firestore, userId: string) =>
  metaDocRef(database, userId, 'settings');

const notificationLogDocRef = (database: Firestore, userId: string) =>
  metaDocRef(database, userId, 'notificationLog');

const todosSnapshotDocRef = (database: Firestore, userId: string) =>
  metaDocRef(database, userId, 'todosSnapshot');

const firebaseReasonTouchesTodos = (reason: string | null) => (
  reason !== 'notification-log-save'
);

const buildSyncMetaPayload = (reason: string, updatedAt: number) => {
  const touchesTodos = firebaseReasonTouchesTodos(reason);

  return {
    reason,
    schemaVersion: FIREBASE_SCHEMA_VERSION,
    // Only todo mutations advance this counter. Notification-only writes can
    // update the shared sync document without forcing every device to pull todos.
    ...(touchesTodos ? { todoRevision: increment(1) } : {}),
    updatedAt,
    updatedAtIso: new Date(updatedAt).toISOString(),
  };
};

export const setFirebaseRemoteWritesEnabled = (enabled: boolean) => {
  firebaseWritesEnabled = enabled;
};

const enqueueFirebaseWrite = (write: (localChangeAt: number) => Promise<void>) => {
  // Startup hydration also writes the downloaded snapshot into local stores.
  // Ignore those persistence calls while initial sync owns the state; replaying
  // them later can overwrite a newer remote snapshot with stale startup data.
  if (!firebaseWritesEnabled || !isFirebaseConfigured()) {
    return Promise.resolve();
  }

  const localChangeMarked = markLocalFirebaseChange();
  firebaseWriteQueue = firebaseWriteQueue
    .then(async () => {
      const syncMeta = await localChangeMarked;

      await runFirebaseWriteUntilSynced(() => write(syncMeta.lastLocalChangeAt));
    })
    .catch(() => undefined);

  return firebaseWriteQueue;
};

const enqueueFirebaseBackupWrite = (write: () => Promise<void>) => {
  if (!firebaseWritesEnabled || !isFirebaseConfigured()) {
    return Promise.resolve();
  }

  firebaseWriteQueue = firebaseWriteQueue
    .then(() => runFirebaseWriteUntilSynced(write))
    .catch(() => undefined);

  return firebaseWriteQueue;
};

const toTodoSnapshotMap = (todos: Todo[]) => Object.fromEntries(
  todos.map((todo) => [todoDocumentId(todo.id), toFirestoreJson(cloneTodo(todo))]),
);

const normalizeTodosSnapshot = (data: DocumentData | undefined) => {
  if (!data || typeof data.todos !== 'object' || data.todos === null) {
    return null;
  }

  return Object.values(data.todos as Record<string, unknown>)
    .map(normalizeTodo)
    .filter((todo): todo is Todo => Boolean(todo))
    .filter((todo) => !isDevTestTodo(todo));
};

const writeFirebaseAppDataSnapshotForUser = async (
  userId: string,
  snapshot: FirebaseAppDataSnapshot,
  reason: string,
  localChangeSyncedAt = 0,
) => {
  const database = getLocalTodoFirestore();
  const normalizedEntries = normalizeNotificationLogEntries(snapshot.notificationLogEntries);
  const updatedAt = Date.now();
  const batch = writeBatch(database);

  batch.set(
    todosSnapshotDocRef(database, userId),
    {
      schemaVersion: FIREBASE_SCHEMA_VERSION,
      todos: toTodoSnapshotMap(sanitizeFirebaseTodos(snapshot.todos)),
    },
    { merge: false },
  );
  batch.set(
    notificationLogDocRef(database, userId),
    {
      entries: toFirestoreJson(normalizedEntries),
      schemaVersion: FIREBASE_SCHEMA_VERSION,
    },
    { merge: false },
  );
  batch.set(
    syncMetaDocRef(database, userId),
    buildSyncMetaPayload(reason, updatedAt),
    { merge: true },
  );

  await batch.commit();
  lastKnownNotificationLogSignature = notificationLogSignature(normalizedEntries);
  await markRemoteFirebaseWrite(userId, updatedAt, localChangeSyncedAt);

  return updatedAt;
};

const normalizeRemoteMeta = (data: DocumentData | undefined): FirebaseRemoteMeta | null => {
  if (!data) {
    return null;
  }

  const updatedAt = typeof data.updatedAt === 'number' && Number.isFinite(data.updatedAt)
    ? data.updatedAt
    : 0;

  return {
    reason: typeof data.reason === 'string' ? data.reason : null,
    schemaVersion: typeof data.schemaVersion === 'number' ? data.schemaVersion : 0,
    todoRevision: typeof data.todoRevision === 'number' && Number.isFinite(data.todoRevision)
      ? data.todoRevision
      : 0,
    updatedAt,
  };
};

const loadFirebaseRemoteMetaForUser = async (userId: string) => {
  const database = getLocalTodoFirestore();
  const syncMetaSnapshot = await getDoc(syncMetaDocRef(database, userId));
  return normalizeRemoteMeta(syncMetaSnapshot.data());
};

const loadFirebaseAppDataForUser = async (
  userId: string,
  localSettings: AppSettings,
  knownMeta?: FirebaseRemoteMeta | null,
): Promise<{
  meta: FirebaseRemoteMeta | null;
  snapshot: FirebaseAppDataSnapshot;
}> => {
  const database = getLocalTodoFirestore();
  const [
    compactTodosSnapshot,
    notificationLogSnapshot,
  ] = await Promise.all([
    getDoc(todosSnapshotDocRef(database, userId)),
    getDoc(notificationLogDocRef(database, userId)),
  ]);
  const compactTodos = compactTodosSnapshot.exists()
    ? normalizeTodosSnapshot(compactTodosSnapshot.data())
    : null;
  const legacyTodosSnapshot = compactTodos === null
    ? await getDocs(todosCollectionRef(database, userId))
    : null;
  const todos = (compactTodos ?? legacyTodosSnapshot?.docs
    .map((todoSnapshot) => normalizeTodo(todoSnapshot.data()))
    .filter((todo): todo is Todo => Boolean(todo))
    .filter((todo) => !isDevTestTodo(todo)) ?? [])
    .sort((first, second) =>
      Number(second.pinned) - Number(first.pinned) ||
      second.updatedAt - first.updatedAt ||
      second.createdAt - first.createdAt
    );
  const notificationLogData = notificationLogSnapshot.data();

  return {
    meta: knownMeta ?? await loadFirebaseRemoteMetaForUser(userId),
    snapshot: {
      notificationLogEntries: normalizeNotificationLogEntries(notificationLogData?.entries),
      settings: sanitizeFirebaseSettings(localSettings),
      todos,
    },
  };
};

const loadFirebaseTodosForUser = async (
  userId: string,
  knownMeta?: FirebaseRemoteMeta | null,
): Promise<{
  meta: FirebaseRemoteMeta | null;
  todos: Todo[];
}> => {
  const database = getLocalTodoFirestore();
  const [
    compactTodosSnapshot,
    syncMetaSnapshot,
  ] = await Promise.all([
    getDoc(todosSnapshotDocRef(database, userId)),
    knownMeta ? Promise.resolve(null) : getDoc(syncMetaDocRef(database, userId)),
  ]);
  const compactTodos = compactTodosSnapshot.exists()
    ? normalizeTodosSnapshot(compactTodosSnapshot.data())
    : null;
  const legacyTodosSnapshot = compactTodos === null
    ? await getDocs(todosCollectionRef(database, userId))
    : null;
  const todos = compactTodos ?? legacyTodosSnapshot?.docs
    .map((todoSnapshot) => normalizeTodo(todoSnapshot.data()))
    .filter((todo): todo is Todo => Boolean(todo))
    .filter((todo) => !isDevTestTodo(todo)) ?? [];

  return {
    meta: knownMeta ?? normalizeRemoteMeta(syncMetaSnapshot?.data()),
    todos: sortTodos(todos),
  };
};

const localSnapshotHasUserData = (snapshot: FirebaseAppDataSnapshot) => (
  snapshot.todos.length > 0 ||
  snapshot.notificationLogEntries.length > 0
);

const sortTodos = (todos: Todo[]) => (
  todos.sort((first, second) =>
    Number(second.pinned) - Number(first.pinned) ||
    second.updatedAt - first.updatedAt ||
    second.createdAt - first.createdAt
  )
);

const mergeTodos = (remoteTodos: Todo[], localTodos: Todo[]) => {
  const todosById = new Map<string, Todo>();

  remoteTodos.map(cloneTodo).forEach((todo) => {
    todosById.set(todo.id, todo);
  });
  localTodos.map(cloneTodo).forEach((todo) => {
    todosById.set(todo.id, todo);
  });

  return sortTodos(Array.from(todosById.values()));
};

const mergeAppDataSnapshots = (
  remoteSnapshot: FirebaseAppDataSnapshot,
  localSnapshot: FirebaseAppDataSnapshot,
): FirebaseAppDataSnapshot => {
  return {
    notificationLogEntries: normalizeNotificationLogEntries([
      ...localSnapshot.notificationLogEntries,
      ...remoteSnapshot.notificationLogEntries,
    ]),
    settings: normalizeAppSettings(localSnapshot.settings),
    todos: mergeTodos(remoteSnapshot.todos, localSnapshot.todos),
  };
};

const commitTodoUpsertsBatch = async (
  database: Firestore,
  userId: string,
  upserts: Array<[string, Todo]>,
  reason: string,
  updatedAt: number,
) => {
  const todosMap = Object.fromEntries(
    upserts.map(([todoId, todo]) => [todoDocumentId(todoId), toFirestoreJson(cloneTodo(todo))]),
  );
  const todoFieldPaths = Object.keys(todosMap).map((todoKey) => new FieldPath('todos', todoKey));
  const batch = writeBatch(database);

  batch.set(
    todosSnapshotDocRef(database, userId),
    {
      schemaVersion: FIREBASE_SCHEMA_VERSION,
      todos: todosMap,
    },
    {
      mergeFields: [
        'schemaVersion',
        ...todoFieldPaths,
      ],
    },
  );
  batch.set(
    syncMetaDocRef(database, userId),
    buildSyncMetaPayload(reason, updatedAt),
    { merge: true },
  );

  await batch.commit();
};

const flushPendingTodoMutations = () => {
  if (pendingTodoFlushTimer) {
    clearTimeout(pendingTodoFlushTimer);
    pendingTodoFlushTimer = null;
  }

  if (pendingTodoMutations.size === 0) {
    const resolvers = pendingTodoFlushResolvers;
    pendingTodoFlushResolvers = [];
    resolvers.forEach((resolve) => resolve());
    return firebaseWriteQueue;
  }

  const mutationsSnapshot = Array.from(pendingTodoMutations.entries());
  const localChangePromise = pendingTodoLocalChangePromise;
  const resolvers = pendingTodoFlushResolvers;
  pendingTodoMutations = new Map();
  pendingTodoLocalChangePromise = null;
  pendingTodoFlushResolvers = [];

  firebaseWriteQueue = firebaseWriteQueue
    .then(async () => {
      const syncMeta = localChangePromise
        ? await localChangePromise
        : { lastLocalChangeAt: 0 };

      await runFirebaseWriteUntilSynced(async () => {
        const userId = await getLocalTodoFirebaseDataUserId();
        const database = getLocalTodoFirestore();
        const reason = getCoalescedBatchReason(mutationsSnapshot.map(([, mutation]) => mutation));
        const updatedAt = Date.now();
        const hasNonUpsert = mutationsSnapshot.some(([, mutation]) => mutation.kind !== 'upsert');

        if (!hasNonUpsert) {
          const upserts = mutationsSnapshot.map(([todoId, mutation]) => (
            [todoId, (mutation as Extract<PendingTodoMutation, { kind: 'upsert' }>).todo] as [string, Todo]
          ));
          await commitTodoUpsertsBatch(database, userId, upserts, reason, updatedAt);
          await markRemoteFirebaseWrite(userId, updatedAt, syncMeta.lastLocalChangeAt);
          return;
        }

        const updateArgs: Array<string | FieldPath | unknown> = [];
        mutationsSnapshot.forEach(([todoId, mutation]) => {
          const todoKey = todoDocumentId(todoId);
          if (mutation.kind === 'upsert') {
            updateArgs.push(
              new FieldPath('todos', todoKey),
              toFirestoreJson(cloneTodo(mutation.todo)),
            );
          } else if (mutation.kind === 'delete') {
            updateArgs.push(
              new FieldPath('todos', todoKey),
              deleteField(),
            );
          } else {
            if (mutation.done !== undefined) {
              updateArgs.push(
                new FieldPath('todos', todoKey, 'done'),
                mutation.done,
              );
            }
            if (mutation.filters !== undefined) {
              updateArgs.push(
                new FieldPath('todos', todoKey, 'filters'),
                toFirestoreJson(mutation.filters),
              );
            }
            updateArgs.push(
              new FieldPath('todos', todoKey, 'updatedAt'),
              mutation.updatedAt,
            );
          }
        });
        updateArgs.push('schemaVersion', FIREBASE_SCHEMA_VERSION);

        const [firstField, firstValue, ...restArgs] = updateArgs;
        const batch = writeBatch(database);
        batch.update(
          todosSnapshotDocRef(database, userId),
          firstField as string | FieldPath,
          firstValue,
          ...restArgs,
        );
        batch.set(
          syncMetaDocRef(database, userId),
          buildSyncMetaPayload(reason, updatedAt),
          { merge: true },
        );

        try {
          await batch.commit();
        } catch (error) {
          if (!isFirebaseNotFoundError(error)) {
            throw error;
          }

          const fallbackUpserts = mutationsSnapshot
            .filter((entry): entry is [string, Extract<PendingTodoMutation, { kind: 'upsert' }>] => (
              entry[1].kind === 'upsert'
            ))
            .map(([todoId, mutation]) => [todoId, mutation.todo] as [string, Todo]);

          if (fallbackUpserts.length > 0) {
            await commitTodoUpsertsBatch(database, userId, fallbackUpserts, reason, updatedAt);
          }
        }

        await markRemoteFirebaseWrite(userId, updatedAt, syncMeta.lastLocalChangeAt);
      });
    })
    .catch(() => undefined)
    .finally(() => {
      resolvers.forEach((resolve) => resolve());
    });

  return firebaseWriteQueue;
};

const queueCoalescedTodoMutations = (entries: Array<[string, PendingTodoMutation]>) => {
  if (!firebaseWritesEnabled || !isFirebaseConfigured() || entries.length === 0) {
    return Promise.resolve();
  }

  pendingTodoLocalChangePromise = markLocalFirebaseChange();
  entries.forEach(([todoId, mutation]) => {
    pendingTodoMutations.set(
      todoId,
      mergePendingTodoMutation(pendingTodoMutations.get(todoId), mutation),
    );
  });

  const donePromise = new Promise<void>((resolve) => {
    pendingTodoFlushResolvers.push(resolve);
  });

  if (!pendingTodoFlushTimer) {
    pendingTodoFlushTimer = setTimeout(() => {
      void flushPendingTodoMutations();
    }, FIREBASE_TODO_WRITE_COALESCE_MS);
  }

  return donePromise;
};

export const queueFirebaseTodoUpsert = (todo: Todo) => {
  if (isDevTestTodo(todo)) {
    return Promise.resolve();
  }

  return queueCoalescedTodoMutations([
    [todo.id, { kind: 'upsert', reason: 'todo-upsert', todo: cloneTodo(todo) }],
  ]);
};

export const queueFirebaseTodoDelete = (id: string) => {
  if (id.startsWith('dev-test-')) {
    return Promise.resolve();
  }

  return queueCoalescedTodoMutations([
    [id, { kind: 'delete', reason: 'todo-delete' }],
  ]);
};

export const queueFirebaseTodoDoneUpdate = (
  id: string,
  done: boolean,
  updatedAt: number,
) => {
  if (id.startsWith('dev-test-')) {
    return Promise.resolve();
  }

  return queueCoalescedTodoMutations([
    [id, { done, kind: 'patch', reason: 'todo-done', updatedAt }],
  ]);
};

export const queueFirebaseTodoFiltersUpdate = (
  id: string,
  filters: Todo['filters'],
  updatedAt: number,
) => {
  if (id.startsWith('dev-test-')) {
    return Promise.resolve();
  }

  return queueCoalescedTodoMutations([
    [id, { filters, kind: 'patch', reason: 'todo-filters', updatedAt }],
  ]);
};

export const queueFirebaseTodosUpsertMany = (todos: Todo[]) => {
  const sanitizedTodos = sanitizeFirebaseTodos(todos);

  if (sanitizedTodos.length === 0) {
    return Promise.resolve();
  }

  return queueCoalescedTodoMutations(
    sanitizedTodos.map((todo) => [
      todo.id,
      { kind: 'upsert', reason: 'todos-upsert-many', todo: cloneTodo(todo) },
    ]),
  );
};

export const queueFirebaseTodosReplaceAll = (todos: Todo[]) => {
  if (pendingTodoFlushTimer) {
    clearTimeout(pendingTodoFlushTimer);
    pendingTodoFlushTimer = null;
  }
  pendingTodoMutations = new Map();
  pendingTodoLocalChangePromise = null;
  const supersededResolvers = pendingTodoFlushResolvers;
  pendingTodoFlushResolvers = [];

  const result = enqueueFirebaseWrite(async (localChangeAt) => {
    const userId = await getLocalTodoFirebaseDataUserId();
    const database = getLocalTodoFirestore();
    const updatedAt = Date.now();
    const batch = writeBatch(database);

    batch.set(
      todosSnapshotDocRef(database, userId),
      {
        schemaVersion: FIREBASE_SCHEMA_VERSION,
        todos: toTodoSnapshotMap(sanitizeFirebaseTodos(todos)),
      },
      { merge: false },
    );
    batch.set(
      syncMetaDocRef(database, userId),
      buildSyncMetaPayload('todos-replace-all', updatedAt),
      { merge: true },
    );

    await batch.commit();
    await markRemoteFirebaseWrite(userId, updatedAt, localChangeAt);
  });

  if (supersededResolvers.length > 0) {
    void result.finally(() => {
      supersededResolvers.forEach((resolve) => resolve());
    });
  }

  return result;
};

export const queueFirebaseSettingsSave = (settings: AppSettings) => (
  enqueueFirebaseBackupWrite(async () => {
    const userId = await getLocalTodoFirebaseDataUserId();
    const database = getLocalTodoFirestore();

    await setDoc(
      settingsDocRef(database, userId),
      createFirebaseSettingsDocument(settings),
      { merge: false },
    );
  })
);

export const loadFirebaseSettingsFromBackend = async (): Promise<FirebaseSettingsPullResult> => {
  if (!isFirebaseConfigured()) {
    return { reason: 'firebase-disabled', status: 'skipped' };
  }

  const userId = await getLocalTodoFirebaseDataUserId();
  const database = getLocalTodoFirestore();
  const settingsSnapshot = await getDocFromServer(settingsDocRef(database, userId));

  if (!settingsSnapshot.exists()) {
    return { reason: 'no-remote-settings', status: 'skipped' };
  }

  const settingsData = settingsSnapshot.data();
  const settingsUpdatedAt = (
    typeof settingsData.settingsUpdatedAt === 'number' &&
    Number.isFinite(settingsData.settingsUpdatedAt)
  )
    ? settingsData.settingsUpdatedAt
    : 0;

  return {
    firebaseUserId: userId,
    savedAt: settingsUpdatedAt,
    settings: sanitizeFirebaseSettings(normalizeAppSettings(settingsData)),
    status: 'loaded-remote',
  };
};

const flushPendingNotificationLogSave = () => {
  if (pendingNotificationLogFlushTimer) {
    clearTimeout(pendingNotificationLogFlushTimer);
    pendingNotificationLogFlushTimer = null;
  }

  const entriesToWrite = pendingNotificationLogEntries;
  const signatureToWrite = pendingNotificationLogSignature;
  const localChangePromise = pendingNotificationLogLocalChangePromise;
  const resolvers = pendingNotificationLogFlushResolvers;
  pendingNotificationLogEntries = null;
  pendingNotificationLogSignature = null;
  pendingNotificationLogLocalChangePromise = null;
  pendingNotificationLogFlushResolvers = [];

  if (!entriesToWrite || !signatureToWrite || signatureToWrite === lastKnownNotificationLogSignature) {
    resolvers.forEach((resolve) => resolve());
    return firebaseWriteQueue;
  }

  firebaseWriteQueue = firebaseWriteQueue
    .then(async () => {
      const syncMeta = localChangePromise
        ? await localChangePromise
        : { lastLocalChangeAt: 0 };

      await runFirebaseWriteUntilSynced(async () => {
        const userId = await getLocalTodoFirebaseDataUserId();
        const database = getLocalTodoFirestore();
        const updatedAt = Date.now();
        const batch = writeBatch(database);

        batch.set(
          notificationLogDocRef(database, userId),
          {
            entries: toFirestoreJson(entriesToWrite),
            schemaVersion: FIREBASE_SCHEMA_VERSION,
          },
          { merge: false },
        );
        batch.set(
          syncMetaDocRef(database, userId),
          buildSyncMetaPayload('notification-log-save', updatedAt),
          { merge: true },
        );

        await batch.commit();
        lastKnownNotificationLogSignature = signatureToWrite;
        await markRemoteFirebaseWrite(userId, updatedAt, syncMeta.lastLocalChangeAt);
      });
    })
    .catch(() => undefined)
    .finally(() => {
      resolvers.forEach((resolve) => resolve());
    });

  return firebaseWriteQueue;
};

export const queueFirebaseNotificationLogSave = (entries: NotificationLogEntry[]) => {
  if (!firebaseWritesEnabled || !isFirebaseConfigured()) {
    return Promise.resolve();
  }

  const normalized = normalizeNotificationLogEntries(entries);
  const signature = notificationLogSignature(normalized);

  if (
    signature === lastKnownNotificationLogSignature &&
    pendingNotificationLogSignature === null
  ) {
    return Promise.resolve();
  }

  if (signature === pendingNotificationLogSignature) {
    return new Promise<void>((resolve) => {
      pendingNotificationLogFlushResolvers.push(resolve);
    });
  }

  pendingNotificationLogEntries = normalized;
  pendingNotificationLogSignature = signature;
  pendingNotificationLogLocalChangePromise = markLocalFirebaseChange();

  const donePromise = new Promise<void>((resolve) => {
    pendingNotificationLogFlushResolvers.push(resolve);
  });

  if (!pendingNotificationLogFlushTimer) {
    pendingNotificationLogFlushTimer = setTimeout(() => {
      void flushPendingNotificationLogSave();
    }, FIREBASE_NOTIFICATION_LOG_COALESCE_MS);
  }

  return donePromise;
};

export const flushPendingFirebaseWrites = () => {
  void flushPendingTodoMutations();
  void flushPendingNotificationLogSave();
  return firebaseWriteQueue;
};

export const syncFirebaseAppDataFromLocalSnapshot = async (
  localSnapshot: FirebaseAppDataSnapshot,
  options: { forceUploadLocal?: boolean } = {},
): Promise<FirebaseAppDataSyncResult> => {
  if (!isFirebaseConfigured()) {
    return { status: 'disabled' };
  }

  const userId = await getLocalTodoFirebaseDataUserId();
  const syncMeta = await loadFirebaseSyncMeta();
  const usesSharedDataProfile = hasLocalTodoFirebaseDataUserId();
  const remoteMeta = await loadFirebaseRemoteMetaForUser(userId);
  const remoteUpdatedAt = remoteMeta?.updatedAt ?? 0;

  if (options.forceUploadLocal && localSnapshotHasUserData(localSnapshot)) {
    const uploadedAt = await writeFirebaseAppDataSnapshotForUser(
      userId,
      localSnapshot,
      'trusted-local-recovery-sync',
      syncMeta.lastLocalChangeAt,
    );
    return {
      firebaseUserId: userId,
      remoteUpdatedAt: uploadedAt,
      snapshot: localSnapshot,
      status: 'uploaded-local',
    };
  }

  const lastKnownRemoteAt = Math.max(
    syncMeta.lastRemoteReadAt,
    syncMeta.lastRemoteWriteAt,
  );
  const localHasPendingChanges = (
    syncMeta.firebaseUserId === userId &&
    syncMeta.lastLocalChangeAt > syncMeta.lastLocalSyncedAt
  );
  const remoteUnchanged = (
    remoteMeta !== null &&
    remoteMeta.schemaVersion >= FIREBASE_SCHEMA_VERSION &&
    remoteUpdatedAt > 0 &&
    syncMeta.firebaseUserId === userId &&
    remoteUpdatedAt <= lastKnownRemoteAt &&
    !localHasPendingChanges
  );

  if (remoteUnchanged) {
    lastKnownNotificationLogSignature = notificationLogSignature(
      normalizeNotificationLogEntries(localSnapshot.notificationLogEntries),
    );
    await markRemoteFirebaseRead(userId, remoteUpdatedAt);
    return {
      firebaseUserId: userId,
      reason: 'remote-unchanged',
      remoteUpdatedAt,
      status: 'skipped',
    };
  }

  if (localHasPendingChanges) {
    const uploadedAt = await writeFirebaseAppDataSnapshotForUser(
      userId,
      localSnapshot,
      'recover-pending-local-sync',
      syncMeta.lastLocalChangeAt,
    );
    return {
      firebaseUserId: userId,
      remoteUpdatedAt: uploadedAt,
      snapshot: localSnapshot,
      status: 'uploaded-local',
    };
  }

  const remote = await loadFirebaseAppDataForUser(
    userId,
    localSnapshot.settings,
    remoteMeta,
  );
  const loadedRemoteUpdatedAt = remote.meta?.updatedAt ?? remoteUpdatedAt;
  const remoteHasData = (
    remote.snapshot.todos.length > 0 ||
    remote.snapshot.notificationLogEntries.length > 0
  );
  const shouldMergeLocalIntoRemote = (
    !usesSharedDataProfile &&
    Boolean(syncMeta.firebaseUserId) &&
    syncMeta.firebaseUserId !== userId &&
    remoteHasData &&
    localSnapshotHasUserData(localSnapshot)
  );
  const shouldMergeSharedLocalIntoRemote = (
    usesSharedDataProfile &&
    remoteHasData &&
    localSnapshot.todos.length > remote.snapshot.todos.length
  );
  const shouldUploadLocal = (
    !remoteHasData &&
    localSnapshotHasUserData(localSnapshot)
  );

  if (shouldMergeLocalIntoRemote || shouldMergeSharedLocalIntoRemote) {
    const mergedSnapshot = mergeAppDataSnapshots(remote.snapshot, localSnapshot);
    const uploadedAt = await writeFirebaseAppDataSnapshotForUser(
      userId,
      mergedSnapshot,
      shouldMergeSharedLocalIntoRemote
        ? 'merge-shared-local-remote-sync'
        : 'merge-local-remote-sync',
      syncMeta.lastLocalChangeAt,
    );
    return {
      firebaseUserId: userId,
      remoteUpdatedAt: uploadedAt,
      snapshot: mergedSnapshot,
      status: 'uploaded-local',
    };
  }

  if (shouldUploadLocal) {
    const uploadedAt = await writeFirebaseAppDataSnapshotForUser(
      userId,
      localSnapshot,
      'initial-local-sync',
      syncMeta.lastLocalChangeAt,
    );
    return {
      firebaseUserId: userId,
      remoteUpdatedAt: uploadedAt,
      snapshot: localSnapshot,
      status: 'uploaded-local',
    };
  }

  if (
    remoteMeta !== null &&
    remoteMeta.schemaVersion < FIREBASE_SCHEMA_VERSION &&
    remoteHasData
  ) {
    const migratedAt = await writeFirebaseAppDataSnapshotForUser(
      userId,
      remote.snapshot,
      'migrate-compact-todo-snapshot',
      syncMeta.lastLocalChangeAt,
    );
    return {
      firebaseUserId: userId,
      remoteUpdatedAt: migratedAt,
      snapshot: remote.snapshot,
      status: 'uploaded-local',
    };
  }

  lastKnownNotificationLogSignature = notificationLogSignature(
    remote.snapshot.notificationLogEntries,
  );
  await markRemoteFirebaseRead(userId, loadedRemoteUpdatedAt);

  return {
    firebaseUserId: userId,
    remoteUpdatedAt: loadedRemoteUpdatedAt,
    snapshot: remote.snapshot,
    status: 'loaded-remote',
  };
};

export const loadFirebaseTodosFromBackend = async (
  knownMeta?: FirebaseRemoteMeta | null,
): Promise<FirebaseTodosPullResult> => {
  if (!isFirebaseConfigured()) {
    return { status: 'skipped' };
  }

  const userId = await getLocalTodoFirebaseDataUserId();
  const syncMeta = await loadFirebaseSyncMeta();

  if (
    syncMeta.firebaseUserId === userId &&
    syncMeta.lastLocalChangeAt > syncMeta.lastLocalSyncedAt
  ) {
    return { reason: 'local-pending', status: 'skipped' };
  }

  const remote = await loadFirebaseTodosForUser(userId, knownMeta);
  const remoteUpdatedAt = remote.meta?.updatedAt ?? 0;

  if (!remote.meta && remote.todos.length === 0) {
    return { reason: 'no-remote-data', status: 'skipped' };
  }

  await markRemoteFirebaseRead(userId, remoteUpdatedAt);

  return {
    firebaseUserId: userId,
    remoteUpdatedAt,
    status: 'loaded-remote',
    todos: remote.todos,
  };
};

export const subscribeFirebaseTodoChanges = async (
  onChange: (result: Extract<FirebaseTodosPullResult, { status: 'loaded-remote' }>) => void,
  onError: (error: unknown) => void = () => undefined,
  initialRemoteUpdatedAt = 0,
): Promise<Unsubscribe> => {
  if (!isFirebaseConfigured()) {
    return () => undefined;
  }

  const userId = await getLocalTodoFirebaseDataUserId();
  const database = getLocalTodoFirestore();
  let active = true;
  let lastObservedKey = '';
  let pendingRemoteMeta: FirebaseRemoteMeta | null = null;
  let pullInFlight = false;
  let consecutivePullFailures = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  const locallyAuthoredKeys = new Set<string>();

  const schedulePullRetry = () => {
    if (!active || retryTimer || consecutivePullFailures >= FIREBASE_MAX_PULL_RETRY_ATTEMPTS) {
      return;
    }

    const delay = computeFirebaseRetryDelayMs(
      consecutivePullFailures,
      FIREBASE_PULL_RETRY_BASE_DELAY_MS,
      FIREBASE_PULL_RETRY_MAX_DELAY_MS,
    );
    consecutivePullFailures += 1;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      scheduleRemotePull();
    }, delay);
  };

  // Keep the real-time listener on the tiny sync marker. The compact todo
  // snapshot is read only after another client advances the todo marker.
  const scheduleRemotePull = () => {
    if (!active || pullInFlight || !pendingRemoteMeta) {
      return;
    }

    pullInFlight = true;
    const requestedRemoteMeta = pendingRemoteMeta;
    pendingRemoteMeta = null;

    flushPendingFirebaseWrites()
      .then(() => loadFirebaseTodosFromBackend(requestedRemoteMeta))
      .then((result) => {
        if (!active) {
          return;
        }

        if (result.status === 'loaded-remote') {
          consecutivePullFailures = 0;
          onChange(result);
          return;
        }

        if (result.reason === 'local-pending') {
          // Avoid spinning in a tight loop if a local write failed permanently;
          // retry with bounded exponential backoff.
          if (!pendingRemoteMeta || requestedRemoteMeta.updatedAt > pendingRemoteMeta.updatedAt) {
            pendingRemoteMeta = requestedRemoteMeta;
          }
          schedulePullRetry();
        }
      })
      .catch((error) => {
        if (!active) {
          return;
        }

        onError(error);
        if (isNonRetryableFirebaseError(error)) {
          return;
        }

        if (!pendingRemoteMeta || requestedRemoteMeta.updatedAt > pendingRemoteMeta.updatedAt) {
          pendingRemoteMeta = requestedRemoteMeta;
        }
        schedulePullRetry();
      })
      .finally(() => {
        pullInFlight = false;
        if (active && pendingRemoteMeta && !retryTimer && consecutivePullFailures === 0) {
          scheduleRemotePull();
        }
      });
  };

  const unsubscribe = onSnapshot(
    syncMetaDocRef(database, userId),
    { includeMetadataChanges: true },
    (syncSnapshot) => {
      if (!active) {
        return;
      }

      const remoteMeta = normalizeRemoteMeta(syncSnapshot.data());
      if (!remoteMeta) {
        return;
      }

      const remoteKey = [
        remoteMeta.todoRevision,
        remoteMeta.updatedAt,
        remoteMeta.reason ?? '',
      ].join(':');

      if (syncSnapshot.metadata.hasPendingWrites) {
        locallyAuthoredKeys.add(remoteKey);
        return;
      }

      if (syncSnapshot.metadata.fromCache) {
        return;
      }

      if (locallyAuthoredKeys.delete(remoteKey)) {
        lastObservedKey = remoteKey;
        return;
      }

      if (remoteKey === lastObservedKey) {
        return;
      }
      lastObservedKey = remoteKey;

      if (
        remoteMeta.updatedAt <= initialRemoteUpdatedAt ||
        !firebaseReasonTouchesTodos(remoteMeta.reason)
      ) {
        return;
      }

      consecutivePullFailures = 0;
      if (!pendingRemoteMeta || remoteMeta.updatedAt >= pendingRemoteMeta.updatedAt) {
        pendingRemoteMeta = remoteMeta;
      }
      scheduleRemotePull();
    },
    onError,
  );

  return () => {
    active = false;
    if (retryTimer) {
      clearTimeout(retryTimer);
    }
    unsubscribe();
  };
};

export const waitForPendingFirebaseWrites = () => flushPendingFirebaseWrites();
