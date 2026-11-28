import type { ReminderTime, RepeatPreset } from './reminders';

const letters = 'A-Za-zÇĞİÖŞÜçğıöşü0-9';
const edge = `(?![${letters}])`;
const start = `(^|[^${letters}])`;
const numbers: Record<string, number> = { bir: 1, iki: 2, üç: 3, dört: 4, beş: 5, altı: 6, yedi: 7, sekiz: 8, dokuz: 9, on: 10, 'on bir': 11, 'on iki': 12 };
const weekdays = ['pazar', 'pazartesi', 'salı', 'çarşamba', 'perşembe', 'cuma', 'cumartesi'];
const dayPattern = 'pazartesi|salı|çarşamba|perşembe|cuma|cumartesi|pazar';
const numPattern = 'on iki|on bir|bir|iki|üç|dört|beş|altı|yedi|sekiz|dokuz|on|\\d{1,2}';
const lower = (s: string) => s.toLocaleLowerCase('tr-TR');
const number = (s: string) => numbers[lower(s)] ?? Number(s);
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const escapedName = (name: string) => Array.from(name).map((c) => {
  if ('iİ'.includes(c)) return '[iİ]';
  if ('ıI'.includes(c)) return '[ıI]';
  return c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}).join('');

export function parseTurkishVoice(input: string, lists: string[], now: Date): {
  text: string; date?: string; time?: ReminderTime; repeat?: RepeatPreset; list?: string;
} {
  let text = input;
  const result: { text: string; date?: string; time?: ReminderTime; repeat?: RepeatPreset; list?: string } = { text };
  const take = (pattern: RegExp, apply: (m: RegExpExecArray) => boolean, replacement = '') => {
    const matcher = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g');
    const normalized = lower(text);
    let m: RegExpExecArray | null;
    while ((m = matcher.exec(normalized))) {
      if (apply(m)) {
        text = text.slice(0, m.index) + m[1] + replacement + ' ' + text.slice(m.index + m[0].length);
        break;
      }
      if (!m[0].length) matcher.lastIndex += 1;
    }
  };
  // Require an explicit "add to list" phrase and an existing list.
  for (const list of [...lists].sort((a, b) => b.length - a.length)) {
    const name = escapedName(list);
    const pattern = new RegExp(`${start}(?:(?:ve|bir de)\\s+)?(?:(?:bunu|onu)\\s+)?(?:${name}\\s+liste(?:sine|si|ye)?|${name}(?:['’]?(?:a|e|ya|ye))?\\s+liste(?:sine|si|ye)?|${name}\\s+listesine)\\s+(?:bunu\\s+)?(?:ekle|koy)(?:yiver)?${edge}`, 'iu');
    const before = text;
    take(pattern, () => { result.list = list; return true; });
    if (text !== before) break;
  }
  // "Her pazartesi" supplies both a weekly recurrence and its first date.
  take(new RegExp(`${start}her\\s+(${dayPattern})${edge}`, 'iu'), (m) => { result.repeat = 'weekly'; return true; }, '__VOICE_WEEKDAY__');
  if (text.includes('__VOICE_WEEKDAY__')) {
    const m = new RegExp(`her\\s+(${dayPattern})`, 'iu').exec(lower(input));
    text = text.replace('__VOICE_WEEKDAY__', m?.[1] ?? '');
  }
  take(new RegExp(`${start}(?:(?:ve|bir de)\\s+)?(?:her\\s+(gün|hafta|ay|yıl|sene)|(?:günlük|haftalık|aylık|yıllık)(?:\\s+(?:olarak\\s+)?)?(?:tekrar(?:la| et|lansın)|yinelensin)?|(?:her\\s+)?(gün|hafta|ay|yıl|sene)da\\s+bir)(?:\\s+(?:tekrar(?:la| et|lansın)|yinelensin))?${edge}`, 'iu'), (m) => {
    const v = lower(m[0]);
    result.repeat = v.includes('gün') ? 'daily' : v.includes('hafta') ? 'weekly' : v.includes('ay') ? 'monthly' : 'yearly'; return true;
  });
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const months = ['ocak', 'şubat', 'mart', 'nisan', 'mayıs', 'haziran', 'temmuz', 'ağustos', 'eylül', 'ekim', 'kasım', 'aralık'];
  take(new RegExp(`${start}(\\d{1,2})\\s+(ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)(?:\\s+(\\d{4}))?(?:['’]?(?:da|de|ta|te))?${edge}`, 'iu'), (m) => {
    const day = Number(m[2]); const month = months.indexOf(lower(m[3]));
    let year = m[4] ? Number(m[4]) : date.getFullYear();
    let selected = new Date(year, month, day);
    if (selected.getMonth() !== month || selected.getDate() !== day) return false;
    if (!m[4] && selected < date) { year += 1; selected = new Date(year, month, day); }
    result.date = iso(selected); return true;
  });
  if (!result.date) take(new RegExp(`${start}(bugün|yarın|öbür gün|ertesi gün|(?:bir|iki|üç|dört|beş|altı|yedi|\\d+)\\s+gün\\s+sonra|(?:gelecek hafta|gelecek|önümüzdeki|haftaya|bu)\\s+(?:${dayPattern})|${dayPattern})(?:['’]?(?:a|e|ya|ye|da|de|ta|te))?${edge}`, 'iu'), (m) => {
    const value = lower(m[2]);
    if (value === 'yarın' || value === 'ertesi gün') date.setDate(date.getDate() + 1);
    else if (value === 'öbür gün') date.setDate(date.getDate() + 2);
    else if (value.endsWith('gün sonra')) date.setDate(date.getDate() + number(value.split(' ')[0]));
    else if (value !== 'bugün') {
      const day = value.replace(/^(gelecek hafta|gelecek|önümüzdeki|haftaya|bu)\s+/, '');
      const index = weekdays.indexOf(day);
      if (index < 0) return false;
      let delta = (index - date.getDay() + 7) % 7;
      if (value.startsWith('gelecek hafta ') || value.startsWith('haftaya ')) {
        delta = ((8 - date.getDay()) % 7 || 7) + ((index + 6) % 7);
      } else if (value.startsWith('gelecek ') || value.startsWith('önümüzdeki ')) delta = delta || 7;
      date.setDate(date.getDate() + delta);
    }
    result.date = iso(date); return true;
  });
  // A standalone noon or midnight with an alarm instruction refers to that time.
  take(new RegExp(`${start}(öğlen|öğle|gece yarısı)(?:\\s+(?:için\\s+)?(?:bir\\s+)?(?:alarm|hatırlatıcı)\\s+(?:kur|ayarla|oluştur))${edge}`, 'iu'), (m) => {
    result.time = { hours: lower(m[2]) === 'gece yarısı' ? 0 : 12, minutes: 0 }; return true;
  });
  // Explicit clock markers/suffixes keep ordinary numbers in titles intact.
  const clock = new RegExp(`${start}(?:(sabah|akşam|öğleden sonra|gece)\\s+)?(?:saat\\s+)?(${numPattern})(?:(?:[:.](\\d{2}))|\\s+(buçuk))?(?:['’]?(da|de|ta|te))?${edge}`, 'iu');
  if (!result.time) take(clock, (m) => {
    const phrase = lower(m[0]);
    if (!/saat|sabah|akşam|öğleden sonra|gece/.test(phrase) && !m[6]) return false;
    let h = number(m[3]); const minutes = m[4] ? Number(m[4]) : phrase.includes('buçuk') ? 30 : 0;
    if (!Number.isInteger(h) || h > 23 || minutes > 59) return false;
    if ((phrase.includes('akşam') || phrase.includes('öğleden sonra')) && h < 12) h += 12;
    result.time = { hours: h, minutes }; return true;
  });
  result.text = text;
  return result;
}
