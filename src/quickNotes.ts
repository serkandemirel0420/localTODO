import { DeviceEventEmitter, NativeModules } from 'react-native';

/** Text saved exactly as spoken or selected. It is never parsed into a todo. */
export type QuickNote = {
  id: string;
  text: string;
  source: 'voice' | 'selection';
  createdAt: number;
};

type QuickNotesNativeModule = {
  list: () => Promise<QuickNote[]>;
  put: (id: string, text: string, source: QuickNote['source'], createdAt: number) => Promise<null>;
  remove: (id: string) => Promise<null>;
};

const native = NativeModules.LocalTodoQuickNotes as QuickNotesNativeModule | undefined;

function requireNative() {
  if (!native) throw new Error('Quick notes are only available on Android.');
  return native;
}

export const quickNotes = {
  async list() {
    const notes = await requireNative().list();
    return notes.sort((first, second) => second.createdAt - first.createdAt);
  },
  async addVoice(text: string) {
    const createdAt = Date.now();
    const id = `${createdAt.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    await requireNative().put(id, text, 'voice', createdAt);
  },
  async restore(note: QuickNote) {
    await requireNative().put(note.id, note.text, note.source, note.createdAt);
  },
  async remove(id: string) {
    await requireNative().remove(id);
  },
  /** Runs after any change, including text saved from another app's selection menu. */
  subscribe(listener: () => void) {
    const subscription = DeviceEventEmitter.addListener('LocalTodoQuickNotesChanged', listener);
    return () => subscription.remove();
  },
};
