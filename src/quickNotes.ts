import { DeviceEventEmitter, NativeModules, PermissionsAndroid, Platform } from 'react-native';

/** Text saved exactly as spoken or selected, until the user edits it. It is never parsed into a todo. */
export type QuickNote = {
  id: string;
  text: string;
  source: 'voice' | 'selection' | 'share';
  createdAt: number;
  points?: number;
  /** Set while a reminder is repeating today. */
  remindEvery?: number;
  remindAt?: number;
};

export const QUICK_NOTE_REMINDER_MINUTES = [
  15, 30, 45, 60, 90, 120, 180, 240, 300, 360, 420, 480, 540, 600, 660, 720,
] as const;

export function formatReminderInterval(minutes: number) {
  return minutes < 60 ? `${minutes} min` : `${minutes / 60} h`;
}

type QuickNotesNativeModule = {
  list: () => Promise<QuickNote[]>;
  put: (id: string, text: string, source: QuickNote['source'], createdAt: number) => Promise<null>;
  edit: (id: string, text: string) => Promise<null>;
  addPoints: (id: string, change: number) => Promise<null>;
  remove: (id: string) => Promise<null>;
  setReminder: (id: string, everyMinutes: number) => Promise<null>;
};

const native = NativeModules.LocalTodoQuickNotes as QuickNotesNativeModule | undefined;

function requireNative() {
  if (!native) throw new Error('Quick notes are only available on Android.');
  return native;
}

export const quickNotes = {
  async list() {
    return requireNative().list();
  },
  async addVoice(text: string) {
    const createdAt = Date.now();
    const id = `${createdAt.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    await requireNative().put(id, text, 'voice', createdAt);
  },
  async restore(note: QuickNote) {
    await requireNative().put(note.id, note.text, note.source, note.createdAt);
    if (note.points) await requireNative().addPoints(note.id, note.points);
    if (note.remindEvery) await requireNative().setReminder(note.id, note.remindEvery);
  },
  async edit(id: string, text: string) {
    await requireNative().edit(id, text);
  },
  /** A negative change takes points back. Points never go below zero. */
  async addPoints(id: string, change: number) {
    await requireNative().addPoints(id, change);
  },
  async remove(id: string) {
    await requireNative().remove(id);
  },
  /** Remind every few minutes until midnight. Zero stops the reminder. */
  async setReminder(id: string, everyMinutes: number) {
    const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
    if (everyMinutes && Number(Platform.Version) >= 33 && !await PermissionsAndroid.check(permission)
      && await PermissionsAndroid.request(permission) !== PermissionsAndroid.RESULTS.GRANTED) {
      throw new Error('Allow notifications for Local Todo to get reminders.');
    }
    await requireNative().setReminder(id, everyMinutes);
  },
  /** Runs after any change, including text saved from another app's selection menu. */
  subscribe(listener: () => void) {
    const subscription = DeviceEventEmitter.addListener('LocalTodoQuickNotesChanged', listener);
    return () => subscription.remove();
  },
};
