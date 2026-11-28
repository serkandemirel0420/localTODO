import { parseISODateLabel, toISODateString } from './dates.ts';
import { HABIT_INTERVAL_VALUES, REPEAT_PRESETS, type HabitInterval, type ReminderTime, type RepeatPreset } from './reminders.ts';

export const OPENAI_VOICE_CONNECTION_KEY = 'local-todo.openai-voice.v1';

export type VoicePriority = 'High' | 'Medium' | 'Low' | 'None';
const clearableVoiceFields = ['date', 'lists', 'tags', 'routine', 'reminder', 'repeat', 'notes'] as const;

export type VoiceDraftFields = {
  priority?: VoicePriority;
  tags?: string[];
  tagMode?: 'add' | 'remove' | 'replace';
  lists?: string[];
  date?: string;
  time?: ReminderTime;
  repeat?: RepeatPreset;
  habit?: HabitInterval;
  notes?: string;
  pinned?: boolean;
  clear?: Array<(typeof clearableVoiceFields)[number]>;
};

export type VoiceDateRange = { start: string; end: string };
export type VoiceSource = 'drawer' | 'navigation';
export type VoiceLanguage = 'auto' | 'tr' | 'en';
export type OpenAIVoiceConnection = { url: string; token: string };

export const VOICE_CONTROLS = [
  'home', 'back', 'new', 'settings', 'calendar', 'filters', 'notifications', 'backlog',
  'undo', 'scroll_up', 'scroll_down', 'show_today', 'show_overdue', 'show_routines',
  'show_repeating', 'show_pinned', 'open_task', 'edit_task', 'complete_task', 'reopen_task',
  'pin_task', 'unpin_task', 'delete_task', 'save_draft', 'close_draft', 'rename_draft', 'set_notes',
] as const;

export type VoiceControl = (typeof VOICE_CONTROLS)[number];

const normalizeTarget = (value: string) => value.toLocaleLowerCase().normalize('NFKD')
  .replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function matchVoiceTask<T extends { text: string }>(query: string, todos: T[]): T {
  const target = normalizeTarget(query);
  if (!target) throw new Error('Say the task title to use this command.');
  const exact = todos.filter((todo) => normalizeTarget(todo.text) === target);
  const matches = exact.length ? exact : todos.filter((todo) => normalizeTarget(todo.text).includes(target));
  if (matches.length === 1) return matches[0];
  throw new Error(matches.length ? 'Several tasks match. Say the full task title or include its list.'
    : 'I could not find that task. Try saying its title.');
}

export function validateVoiceConnection(url: string, token: string): OpenAIVoiceConnection {
  url = url.trim();
  token = token.trim();
  if (!/^https:\/\/[^/?#@\\\s]+(?:\/[^\\\s?#]*)?$/.test(url) || !new URL(url).hostname) {
    throw new Error('Enter the HTTPS URL for the voice relay.');
  }
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(token)) {
    throw new Error('Enter the voice relay access token.');
  }
  return { url, token };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function decodeOpenAIVoiceResult(value: unknown, knownLists: string[], knownTags: string[] = []) {
  if (!isRecord(value) || typeof value.transcript !== 'string') {
    throw new Error('The voice relay returned an invalid response.');
  }
  const transcript = value.transcript.trim();
  if (!transcript) throw new Error('No speech was recognized. Please try again.');
  const task = value.task;
  if (!isRecord(task)) throw new Error('The voice relay returned an invalid response.');

  const knownLabels = new Set(knownLists);
  const labels = Array.isArray(task.lists) ? task.lists : [];
  const lists = [...new Set(labels.filter((label): label is string => (
    typeof label === 'string' && knownLabels.has(label)
  )))];
  const note = typeof task.note === 'string' ? task.note.trim() : '';
  const priority = (['High', 'Medium', 'Low', 'None'] as const).find((level) => level === task.priority)
    ?? (task.highPriority === true ? 'High' : undefined);
  const tagKey = (label: string) => label.replace(/^#+/, '').trim().toLocaleLowerCase();
  const tagsByKey = new Map(knownTags.map((label) => [tagKey(label), label]));
  const tags = new Map<string, string>();
  if (Array.isArray(task.tags)) {
    for (const value of task.tags) {
      if (typeof value !== 'string') continue;
      const label = value.replace(/^#+/, '').trim().replace(/\s+/g, ' ');
      const key = tagKey(label);
      if (key && !tags.has(key)) tags.set(key, tagsByKey.get(key) ?? label);
    }
  }
  const fields = { ...(priority && { priority }), ...(tags.size && { tags: [...tags.values()] }) };
  if (task.action === 'control') {
    const command = VOICE_CONTROLS.find((value) => value === task.command);
    if (!command) throw new Error('That voice command is unavailable on this screen.');
    if (labels.length && lists.length !== 1) throw new Error(note || 'I could not match that list.');
    const query = typeof task.query === 'string' ? task.query.trim() : '';
    return { action: 'control', command, query, list: lists[0], transcript, note } as const;
  }
  if (task.action === 'show_lists') {
    return { action: 'show_lists', transcript, note } as const;
  }
  if (task.action === 'search' || task.action === 'show_list') {
    const query = typeof task.query === 'string' ? task.query.trim() : '';
    if ((task.action === 'show_list' || labels.length > 0) && lists.length !== 1) {
      throw new Error(note || 'I could not match that list. Say its name and try again.');
    }
    const range = task.dateRange;
    const dateRange = isRecord(range) && typeof range.start === 'string' && typeof range.end === 'string'
      && parseISODateLabel(range.start) && parseISODateLabel(range.end) && range.start <= range.end
      ? { start: range.start, end: range.end }
      : undefined;
    if (range && !dateRange) throw new Error('I could not match that date range. Try saying the dates again.');
    if (!query && !lists.length && !priority && !tags.size && !dateRange) {
      throw new Error('Say what you want to search for.');
    }
    return { action: task.action, query, list: lists[0], highPriority: priority === 'High', ...fields,
      ...(dateRange && { dateRange }), transcript, note } as const;
  }
  if (task.action === 'clarify') throw new Error(note || 'I could not match that command. Please try again.');
  if (task.action !== 'create' && task.action !== 'update_draft') {
    throw new Error('No task was recognized. Please try again.');
  }
  const date = typeof task.date === 'string' && parseISODateLabel(task.date) ? task.date : undefined;
  const clock = typeof task.time === 'string' && task.time.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  const time = clock ? { hours: Number(clock[1]), minutes: Number(clock[2]) } : undefined;
  const repeat = REPEAT_PRESETS.find(({ id }) => id === task.repeat)?.id;
  const habit = HABIT_INTERVAL_VALUES.find((interval) => interval === task.habit);
  const tagMode = (['add', 'remove', 'replace'] as const).find((mode) => mode === task.tagMode);
  const requestedClear = Array.isArray(task.clear) ? task.clear : [];
  const clear = clearableVoiceFields.filter((name) => requestedClear.includes(name));
  const pinned = typeof task.pinned === 'boolean' ? task.pinned : undefined;
  const notesText = typeof task.notes === 'string' ? task.notes.trim() : undefined;
  const notes = note ? [note] : [];
  if (labels.some((label) => !knownLabels.has(label))) notes.push('Review the list selection.');
  if ((task.date && !date) || (task.time && !time) || (task.repeat && !repeat) || (task.habit && !habit)) {
    notes.push('Review the reminder date, time, and repeat setting.');
  }
  const draftFields = { lists, date, time, repeat, ...fields,
    ...(habit && { habit }), ...(tagMode && { tagMode }), ...(clear.length && { clear }),
    ...(pinned !== undefined && { pinned }), ...(notesText !== undefined && { notes: notesText }),
  };
  if (task.action === 'update_draft') {
    if (!priority && !tags.size && !lists.length && !date && !time && !repeat && !habit &&
      pinned === undefined && notesText === undefined && !clear.length) {
      throw new Error(notes.join(' ') || 'Say which fields you want to update.');
    }
    return { action: 'update_draft', ...draftFields, transcript, note: notes.join(' ') } as const;
  }
  if (typeof task.title !== 'string' || !task.title.trim()) {
    throw new Error('No task was recognized. Please try again.');
  }
  return { action: 'create', title: task.title.trim(), ...draftFields, transcript, note: notes.join(' ') } as const;
}

export function resolveSpokenReminderDate(
  date: string | undefined,
  time: ReminderTime | undefined,
  repeat: RepeatPreset | undefined,
  now = new Date(),
) {
  if (date || !time) return date;
  const firstAlarm = new Date(now);
  firstAlarm.setHours(time.hours, time.minutes, 0, 0);
  if (firstAlarm <= now && (!repeat || repeat === 'none' || repeat === 'daily')) {
    firstAlarm.setDate(firstAlarm.getDate() + 1);
  }
  return toISODateString(firstAlarm);
}

export async function fetchOpenAIVoiceTodo(
  connection: OpenAIVoiceConnection,
  audioPath: string,
  language: VoiceLanguage,
  source: VoiceSource,
  knownLists: string[],
  currentList: string | null,
  knownTags: string[],
  titleMaxLength: number,
  signal: AbortSignal,
) {
  const now = new Date();
  const body = new FormData();
  body.append('audio', { uri: `file://${audioPath}`, name: 'recording.wav', type: 'audio/wav' } as unknown as Blob);
  body.append('context', JSON.stringify({
    language,
    source,
    lists: knownLists,
    currentList,
    knownTags,
    titleMaxLength,
    localDate: toISODateString(now),
    localTime: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }));

  const response = await fetch(connection.url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${connection.token}` },
    signal,
    body,
  });
  if (response.status === 401) throw new Error('The relay rejected the access token. Check Voice settings.');
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    switch (error?.code) {
      case 'openai_quota': throw new Error('The OpenAI project has no available API quota. Check API billing and the project budget.');
      case 'openai_rate_limit': throw new Error('OpenAI is rate limiting requests. Try again shortly.');
      case 'openai_api_key': throw new Error('OpenAI rejected the API key stored on the relay.');
      case 'relay_busy': throw new Error('The relay is processing another recording. Try again shortly.');
      default: throw new Error('The OpenAI voice request failed. Check the relay and try again.');
    }
  }
  return decodeOpenAIVoiceResult(await response.json(), knownLists, knownTags);
}
