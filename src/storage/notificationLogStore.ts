import AsyncStorage from '@react-native-async-storage/async-storage';

import { createAsyncMutationQueue } from '../asyncMutationQueue';

const STORAGE_KEY = 'local-todo.notification-log.v1';
const NOTIFICATION_LOG_LIMIT = 100;
const enqueueNotificationLogMutation = createAsyncMutationQueue();

export type NotificationLogEntry = {
  body: string;
  id: string;
  receivedAt: number;
  requestIdentifier: string;
  subtitle: string;
  title: string;
  todoId: string | null;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const normalizeNotificationText = (value: unknown) => (
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
);

const normalizeNotificationLogEntry = (
  value: unknown,
): NotificationLogEntry | null => {
  if (!isRecord(value)) {
    return null;
  }

  const requestIdentifier = normalizeNotificationText(value.requestIdentifier);
  const receivedAt = typeof value.receivedAt === 'number' && Number.isFinite(value.receivedAt)
    ? value.receivedAt
    : 0;
  const id = normalizeNotificationText(value.id) || (
    requestIdentifier && receivedAt > 0 ? `${requestIdentifier}:${receivedAt}` : ''
  );

  if (!id || !requestIdentifier || receivedAt <= 0) {
    return null;
  }

  const todoId = normalizeNotificationText(value.todoId);

  return {
    body: normalizeNotificationText(value.body),
    id,
    receivedAt,
    requestIdentifier,
    subtitle: normalizeNotificationText(value.subtitle),
    title: normalizeNotificationText(value.title) || 'Notification',
    todoId: todoId || null,
  };
};

export const normalizeNotificationLogEntries = (
  value: unknown,
): NotificationLogEntry[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  const entriesById = new Map<string, NotificationLogEntry>();

  value.forEach((item) => {
    const entry = normalizeNotificationLogEntry(item);
    if (entry) {
      entriesById.set(entry.id, entry);
    }
  });

  return Array.from(entriesById.values())
    .sort((first, second) => second.receivedAt - first.receivedAt)
    .slice(0, NOTIFICATION_LOG_LIMIT);
};

const loadNotificationLog = async () => {
  const stored = await AsyncStorage.getItem(STORAGE_KEY);
  const value: unknown = stored ? JSON.parse(stored) : null;
  const record = isRecord(value) && !Array.isArray(value) ? value : null;
  const deletedIds = Array.isArray(record?.deletedIds)
    ? record.deletedIds.filter((id): id is string => typeof id === 'string')
    : [];

  return {
    stored,
    entries: normalizeNotificationLogEntries(record ? record.entries : value),
    deletedIds: new Set(deletedIds),
  };
};

const updateNotificationLog = (
  update: (current: Awaited<ReturnType<typeof loadNotificationLog>>) => NotificationLogEntry[],
) => enqueueNotificationLogMutation(async () => {
  const current = await loadNotificationLog();
  const entries = normalizeNotificationLogEntries(
    update(current).filter((entry) => !current.deletedIds.has(entry.id)),
  );
  const serialized = JSON.stringify({ entries, deletedIds: Array.from(current.deletedIds) });
  if (serialized !== current.stored) {
    await AsyncStorage.setItem(STORAGE_KEY, serialized);
  }
  return entries;
});

const deleteNotificationLogEntries = (ids: string[]) => updateNotificationLog((current) => {
  // Android can surface a delivered notification again while it remains in the tray.
  // Remember the delivery ID so a future occurrence of the same alarm still appears.
  ids.forEach((id) => current.deletedIds.add(id));
  return current.entries;
});

export const notificationLogStore = {
  append(entry: NotificationLogEntry) {
    return updateNotificationLog((current) => [entry, ...current.entries]);
  },

  delete(id: string) {
    return deleteNotificationLogEntries([id]);
  },

  async load() {
    return (await loadNotificationLog()).entries;
  },

  deleteMany: deleteNotificationLogEntries,

  merge(entries: NotificationLogEntry[]) {
    return updateNotificationLog((current) => [...entries, ...current.entries]);
  },

  replaceAll(entries: NotificationLogEntry[]) {
    return updateNotificationLog(() => entries);
  },
};
