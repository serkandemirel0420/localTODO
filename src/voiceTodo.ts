import * as chrono from 'chrono-node';
import type { VoiceControl, VoiceSource } from './openAIVoice.ts';
import type { ReminderTime, RepeatPreset } from './reminders';
import { parseTurkishVoice } from './voiceTodoTurkish.ts';

export type VoiceTodo = { title: string; date?: string; time?: ReminderTime; repeat?: RepeatPreset; list?: string };

/** Parse known instructions locally and leave uncertain words available for review. */
export function parseVoiceTodo(transcript: string, lists: string[], now = new Date()): VoiceTodo {
  const turkish = parseTurkishVoice(transcript.trim(), lists, now);
  let text = turkish.text;
  const result: VoiceTodo = { title: text, ...(turkish.date ? { date: turkish.date } : {}), ...(turkish.time ? { time: turkish.time } : {}), ...(turkish.repeat ? { repeat: turkish.repeat } : {}), ...(turkish.list ? { list: turkish.list } : {}) };
  const take = (pattern: RegExp, apply: (match: RegExpMatchArray) => boolean) => {
    const match = text.match(pattern);
    if (match && apply(match)) text = text.slice(0, match.index) + ' ' + text.slice((match.index ?? 0) + match[0].length);
  };
  const escaped = [...lists].sort((a, b) => b.length - a.length).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (escaped.length && !result.list) {
    take(new RegExp(`\\b(?:and\\s+)?(?:add (?:it |this )?to (?:the )?(?:list )?|(?:on|in) (?:the )?list )(${escaped.join('|')})(?:\\s+list)?(?=$|[,.!?]|\\s+(?:and|at|on|tomorrow|today|repeat|every)\\b)`, 'i'), (m) => {
      result.list = lists.find((name) => name.toLocaleLowerCase() === m[1].toLocaleLowerCase());
      return !!result.list;
    });
  }
  if (!result.repeat) take(/\b(?:and\s+)?(?:repeat(?:ing)?\s+|every\s+)(day|daily|week|weekly|month|monthly|year|yearly)\b/i, (m) => {
    const value = m[1].toLowerCase();
    result.repeat = value.startsWith('day') || value === 'daily' ? 'daily' : value.startsWith('week') ? 'weekly' : value.startsWith('month') ? 'monthly' : 'yearly';
    return true;
  });
  // A range is ambiguous for a single reminder, so retain it in the title.
  const matches = chrono.parse(text, now, { forwardDate: true });
  for (const match of [...matches].reverse()) {
    if (match.end) continue;
    const components = match.start;
    const hasDate = components.isCertain('day') || components.isCertain('weekday');
    const hasTime = components.isCertain('hour');
    if ((!hasDate && !hasTime) || (hasDate && result.date) || (hasTime && result.time)) continue;
    const date = components.date();
    if (hasDate) result.date = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    if (hasTime) result.time = { hours: date.getHours(), minutes: date.getMinutes() };
    text = text.slice(0, match.index) + ' ' + text.slice(match.index + match.text.length);
  }
  result.title = text.replace(/\s*[,;]+\s*/g, ' ').replace(/([.!?])(?:\s+[.!?])+/g, '$1').replace(/\s+/g, ' ').replace(/^[\s,.!?]+|[\s,;]+$/g, '').trim();
  const shopping = /^(?:buy|by|get|pick up)\b/i.test(result.title)
    && /\b(?:milk|cheese|bread|eggs?|groceries|fruit|vegetables|yogurt|rice|pasta|butter|flour|sugar|coffee|tea)\b/i.test(result.title);
  if (shopping) {
    result.title = result.title.replace(/^by\b/i, 'Buy').replace(/\b(?:sok|shock|şok) market\b/giu, 'Şok Market');
    if (!result.list && !/\b(?:add (?:it |this )?to|(?:on|in) (?:the )?list)\b/i.test(result.title)) {
      const groceryLists = lists.filter((label) => /^(?:groceries|grocery(?: list)?|market|market alışverişi)$/iu.test(label.trim()));
      const groceryList = groceryLists.length === 1 ? groceryLists[0]
        : groceryLists.find((label) => /^groceries$/i.test(label.trim()));
      if (groceryList) result.list = groceryList;
    }
  }
  return result;
}

/** Recognize explicit navigation commands when the offline engine is in use. */
export function parseOfflineVoiceCommand(
  transcript: string, knownLists: string[], currentList: string | null, source: VoiceSource = 'navigation',
) {
  const phrase = transcript.trim().replace(/[.!?]+$/, '').trim();
  const control = (command: VoiceControl, query = '') => (
    { action: 'control', command, query, list: undefined, transcript, note: '' } as const
  );
  if (/^(?:go back|back)$/i.test(phrase)) return control('back');
  if (source === 'drawer') {
    if (/^save(?: draft| task| item)?$/i.test(phrase)) return control('save_draft');
    if (/^(?:close draft|close editor|cancel)$/i.test(phrase)) return control('close_draft');
    const title = phrase.match(/^(?:rename|set)(?: the)? title to (.+)$/i);
    if (title) return control('rename_draft', title[1]);
    const notes = phrase.match(/^(?:set|replace)(?: the)? notes (?:with|to) (.+)$/i);
    if (notes) return control('set_notes', notes[1]);
    return null;
  }
  const shortcuts: Record<string, VoiceControl> = {
    'home': 'home', 'go home': 'home', 'new task': 'new', 'new item': 'new', 'undo': 'undo',
    'scroll up': 'scroll_up', 'scroll down': 'scroll_down', 'show today': 'show_today',
    'show overdue': 'show_overdue', 'show routines': 'show_routines', 'show repeating': 'show_repeating',
    'show pinned': 'show_pinned',
  };
  const lower = phrase.toLocaleLowerCase();
  if (Object.hasOwn(shortcuts, lower)) return control(shortcuts[lower]);
  const screen = lower.match(/^(?:open |show )?(settings|calendar|filters|notifications|backlog)$/);
  if (screen) return control(screen[1] as VoiceControl);
  const taskAction = phrase.match(/^(open task|edit task|complete task|reopen task|pin task|unpin task|delete task) (.+)$/i);
  if (taskAction) return control(taskAction[1].toLowerCase().replace(' ', '_') as VoiceControl, taskAction[2]);
  const search = phrase.match(/^(?:search(?: for)?|find|ara)\s+(.+)$/i) ?? phrase.match(/^(.+)\s+ara$/i);
  if (search) {
    return { action: 'search', query: search[1], list: undefined, highPriority: false, transcript, note: '' } as const;
  }
  const matchList = (label: string) => {
    const normalized = label.trim().toLocaleLowerCase();
    return knownLists.find((name) => name.toLocaleLowerCase() === normalized);
  };
  if (/^(?:show(?: me)?|bring me|open) (?:my |the |all )?lists?$/i.test(phrase)) {
    return { action: 'show_lists', transcript, note: '' } as const;
  }
  const show = phrase.match(/^(?:show(?: me)?|open|bring me)(?: the)?\s+(.+)$/i);
  const important = show?.[1].match(/^(?:important|high[- ]priority)(?: items| ones| tasks)? (?:in|on|from) (.+)$/i);
  const requestedList = (important?.[1] ?? show?.[1] ?? phrase).replace(/^my\s+|^the\s+/i, '');
  const list = /^this list$/i.test(requestedList) ? currentList
    : matchList(requestedList.replace(/^list\s+/i, '').replace(/\s+list$/i, ''));
  if (list) {
    return { action: 'show_list', query: '', list, highPriority: Boolean(important), transcript, note: '' } as const;
  }
  if (show) throw new Error('I could not match that list. Say its name and try again.');
  return null;
}


export function fitVoiceTitle(previous: string, dictated: string, maxLength: number, hasExtractedDate = false) {
  const current = previous.trim().replace(/\s+/g, ' ');
  const incoming = dictated.trim().replace(/\s+/g, ' ');
  const comparable = (text: string) => text.toLocaleLowerCase('tr').replace(/[\s.,!?;:]+/g, ' ').trim();
  const currentWithoutDate = hasExtractedDate
    ? current.replace(/^(?:yarın|bugün|tomorrow|today)(?=$|[\s,.:;-])[\s,.:;-]*/iu, '')
    : current;
  const title = current && (comparable(current) === comparable(incoming)
      || (hasExtractedDate && comparable(currentWithoutDate) === comparable(incoming)))
    ? incoming
    : [current, incoming].filter(Boolean).join(' ');
  if (title.length <= maxLength) return { title, overflow: '' };
  const prefix = title.slice(0, maxLength);
  const boundary = prefix.lastIndexOf(' ');
  const cut = boundary >= Math.floor(maxLength / 2) ? boundary : maxLength;
  return { title: title.slice(0, cut).trimEnd(), overflow: title.slice(cut).trim() };
}
