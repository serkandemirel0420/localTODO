import { parseISODateLabel, toISODateString } from './dates.ts';
import { HABIT_INTERVAL_VALUES, REPEAT_PRESETS, type HabitInterval, type ReminderTime, type RepeatPreset } from './reminders.ts';

export const OPENAI_VOICE_CONNECTION_KEY = 'local-todo.openai-voice.v1';

export type VoicePriority = 'High' | 'Medium' | 'Low' | 'None';
const clearableVoiceFields = ['date', 'lists', 'tags', 'routine', 'reminder', 'repeat', 'notes'] as const;

export type VoiceDraftFields = {
  title?: string;
  priority?: VoicePriority;
  tags?: string[];
  tagMode?: 'add' | 'remove' | 'replace';
  lists?: string[];
  date?: string;
  time?: ReminderTime;
  repeat?: RepeatPreset;
  habit?: HabitInterval;
  notes?: string;
  notesMode?: 'append' | 'replace';
  pinned?: boolean;
  clear?: Array<(typeof clearableVoiceFields)[number]>;
};

export type VoiceDraftContext = {
  title?: string;
  content?: string;
  lists?: string[];
  tags?: string[];
  date?: string;
  time?: string;
  repeat?: RepeatPreset;
  habit?: HabitInterval;
  priority?: VoicePriority;
  pinned?: boolean;
  lastTranscript?: string;
};

export type VoiceDateRange = { start: string; end: string };
export type VoiceSearchSort = 'newest' | 'oldest' | 'date' | 'priority';
export type VoiceRecentTaskContext = {
  title: string;
  lists?: string[];
  tags?: string[];
  date?: string;
  priority?: VoicePriority;
  pinned?: boolean;
  habit?: HabitInterval;
  createdAt: string;
  updatedAt?: string;
};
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

function decodeVoiceTranscript(value: unknown): string {
  if (!isRecord(value) || typeof value.transcript !== 'string') {
    throw new Error('The voice relay returned an invalid response.');
  }
  const transcript = value.transcript.trim();
  if (!transcript) throw new Error('No speech was recognized. Please try again.');
  return transcript;
}

export function decodeOpenAIVoiceResult(value: unknown, knownLists: string[], knownTags: string[] = []) {
  const transcript = decodeVoiceTranscript(value);
  const task = isRecord(value) ? value.task : undefined;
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
    const parseRange = (range: unknown) => (
      isRecord(range) && typeof range.start === 'string' && typeof range.end === 'string'
      && parseISODateLabel(range.start) && parseISODateLabel(range.end) && range.start <= range.end
        ? { start: range.start, end: range.end }
        : undefined
    );
    const dateRange = parseRange(task.dateRange);
    if (task.dateRange && !dateRange) throw new Error('I could not match that date range. Try saying the dates again.');
    const createdRange = parseRange(task.createdRange);
    if (task.createdRange && !createdRange) throw new Error('I could not match that date range. Try saying the dates again.');
    const sortBy = (['newest', 'oldest', 'date', 'priority'] as const).find((mode) => mode === task.sortBy);
    const pinned = task.pinned === true ? true : undefined;
    const overdueOnly = task.overdueOnly === true ? true : undefined;
    const noDate = task.noDate === true ? true : undefined;
    const routinesOnly = task.routinesOnly === true ? true : undefined;
    const repeatingOnly = task.repeatingOnly === true ? true : undefined;
    if (!query && !lists.length && !priority && !tags.size && !dateRange && !createdRange
      && !sortBy && !pinned && !overdueOnly && !noDate && !routinesOnly && !repeatingOnly) {
      throw new Error('Say what you want to search for.');
    }
    return {
      action: task.action,
      query,
      list: lists[0],
      highPriority: priority === 'High',
      ...fields,
      ...(dateRange && { dateRange }),
      ...(createdRange && { createdRange }),
      ...(sortBy && { sortBy }),
      ...(pinned && { pinned }),
      ...(overdueOnly && { overdueOnly }),
      ...(noDate && { noDate }),
      ...(routinesOnly && { routinesOnly }),
      ...(repeatingOnly && { repeatingOnly }),
      transcript,
      note,
    } as const;
  }
  if (task.action === 'clarify') throw new Error(note || 'I could not match that command. Please try again.');
  if (task.action !== 'create' && task.action !== 'update_draft' && task.action !== 'copy_draft') {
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
  const notesMode = task.notesMode === 'append' ? 'append' as const : undefined;
  const notes = note ? [note] : [];
  if (labels.some((label) => !knownLabels.has(label))) notes.push('Review the list selection.');
  if ((task.date && !date) || (task.time && !time) || (task.repeat && !repeat) || (task.habit && !habit)) {
    notes.push('Review the reminder date, time, and repeat setting.');
  }
  const draftFields = { lists, date, time, repeat, ...fields,
    ...(habit && { habit }), ...(tagMode && { tagMode }), ...(clear.length && { clear }),
    ...(pinned !== undefined && { pinned }), ...(notesText !== undefined && { notes: notesText, ...(notesMode && { notesMode }) }),
  };
  const title = typeof task.title === 'string' && task.title.trim() ? task.title.trim() : undefined;
  if (task.action === 'copy_draft') return { action: 'copy_draft', ...draftFields, transcript, note: notes.join(' ') } as const;
  if (task.action === 'update_draft') {
    if (!title && !priority && !tags.size && !lists.length && !date && !time && !repeat && !habit &&
      pinned === undefined && notesText === undefined && !clear.length) {
      throw new Error(notes.join(' ') || 'Say which fields you want to update.');
    }
    return { action: 'update_draft', ...(title && { title }), ...draftFields, transcript, note: notes.join(' ') } as const;
  }
  if (!title) {
    throw new Error('No task was recognized. Please try again.');
  }
  return { action: 'create', title, ...draftFields, transcript, note: notes.join(' ') } as const;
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

type VoiceRelayInput = { audioPath: string } | { transcript: string };
type VoiceRelayContext = {
  language: VoiceLanguage;
  source: VoiceSource;
  lists: string[];
  currentList: string | null;
  knownTags?: string[];
  target?: 'content';
  editing?: true;
  draft?: VoiceDraftContext;
  recentTasks?: VoiceRecentTaskContext[];
  transcriptOnly?: true;
};

async function requestVoiceRelay(
  connection: OpenAIVoiceConnection,
  input: VoiceRelayInput,
  context: VoiceRelayContext,
  signal: AbortSignal,
): Promise<unknown> {
  const now = new Date();
  const body = new FormData();
  if ('audioPath' in input) {
    body.append('audio', { uri: `file://${input.audioPath}`, name: 'recording.wav', type: 'audio/wav' } as unknown as Blob);
  } else {
    body.append('transcript', input.transcript);
  }
  body.append('context', JSON.stringify({
    ...context,
    localDate: toISODateString(now),
    localTime: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }));

  const sendRequest = () => fetch(connection.url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${connection.token}` },
    signal,
    body,
  });
  let response: Response;
  try {
    response = await sendRequest();
    if (!response.ok && [502, 503, 504].includes(response.status) && !signal.aborted) {
      await new Promise((resolve) => setTimeout(resolve, 700));
      if (!signal.aborted) response = await sendRequest();
    }
  } catch (error) {
    if (signal.aborted) throw error;
    await new Promise((resolve) => setTimeout(resolve, 700));
    if (signal.aborted) throw error;
    response = await sendRequest();
  }
  if (response.status === 401) throw new Error('The voice relay rejected the access token. Check Voice input settings.');
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    switch (error?.code) {
      case 'openai_quota': throw new Error('Voice AI quota is exhausted. Check API billing and project budget.');
      case 'openai_rate_limit': throw new Error('Voice AI is rate limiting requests. Try again shortly.');
      case 'openai_api_key': throw new Error('The voice relay API key was rejected.');
      case 'relay_busy': throw new Error('The voice relay is busy. Try again in a moment.');
      default: throw new Error('Voice processing failed. Please try again.');
    }
  }
  return response.json();
}

export async function fetchOpenAIVoiceTodo(
  connection: OpenAIVoiceConnection,
  input: VoiceRelayInput,
  language: VoiceLanguage,
  source: VoiceSource,
  knownLists: string[],
  currentList: string | null,
  knownTags: string[],
  signal: AbortSignal,
  target: 'title' | 'content' = 'title',
  editing = false,
  draft?: VoiceDraftContext,
  recentTasks?: VoiceRecentTaskContext[],
) {
  const result = await requestVoiceRelay(connection, input, {
    language,
    source,
    ...(target === 'content' && { target }),
    ...(editing && { editing: true }),
    ...(source === 'drawer' && draft && Object.keys(draft).length > 0 && { draft }),
    ...(recentTasks?.length && { recentTasks }),
    lists: knownLists,
    currentList,
    knownTags,
  }, signal);
  return decodeOpenAIVoiceResult(result, knownLists, knownTags);
}

export async function fetchOpenAIVoiceTranscript(
  connection: OpenAIVoiceConnection,
  audioPath: string,
  language: VoiceLanguage,
  signal: AbortSignal,
) {
  const result = await requestVoiceRelay(connection, { audioPath }, {
    language,
    source: 'drawer',
    target: 'content',
    transcriptOnly: true,
    lists: [],
    currentList: null,
  }, signal);
  return decodeVoiceTranscript(result);
}
