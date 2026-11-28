import test from 'node:test';
import assert from 'node:assert/strict';
import { fitVoiceTitle, parseVoiceTodo } from '../src/voiceTodo.ts';

const now = new Date(2026, 10, 16, 12);
test('extracts the requested title, date, time, repeat and known list', () => {
  assert.deepEqual(parseVoiceTodo('buy milk tomorrow, at 2pm, repeat weekly, add to the list grocery', ['Grocery'], now), {
    title: 'buy milk', date: '2026-11-17', time: { hours: 14, minutes: 0 }, repeat: 'weekly', list: 'Grocery',
  });
});
test('keeps unknown lists and invalid time in title', () => {
  assert.deepEqual(parseVoiceTodo('call Sam at 25:70, add to the list missing', ['Grocery'], now), { title: 'call Sam at 25:70 add to the list missing' });
});
test('handles midnight and explicit weekdays', () => {
  assert.deepEqual(parseVoiceTodo('call tomorrow at 12am every day', [], now), { title: 'call', date: '2026-11-17', time: { hours: 0, minutes: 0 }, repeat: 'daily' });
  assert.equal(parseVoiceTodo('call on Friday', [], now).date, '2026-11-20');
});
test('understands a sentence with time before date and preserves the task', () => {
  assert.deepEqual(parseVoiceTodo('I will buy milk at 9am tomorrow', ['Grocery'], now), {
    title: 'I will buy milk', date: '2026-11-17', time: { hours: 9, minutes: 0 },
  });
});
test('understands spoken relative dates and list in a sentence', () => {
  assert.deepEqual(parseVoiceTodo('Buy milk in three days and add it to Grocery', ['Grocery'], now), {
    title: 'Buy milk', date: '2026-11-19', list: 'Grocery',
  });
});
test('extracts Turkish date, clock time, repetition and list', () => {
  assert.deepEqual(parseVoiceTodo("Yarın saat 9'da süt alacağım, her hafta tekrarla ve Market listesine ekle", ['Market'], now), {
    title: 'süt alacağım', date: '2026-11-17', time: { hours: 9, minutes: 0 }, repeat: 'weekly', list: 'Market',
  });
});
test('handles Turkish weekdays, spoken time and weekly recurrence', () => {
  assert.deepEqual(parseVoiceTodo('Her cuma akşam saat dokuzda annemi ara', [], now), {
    title: 'annemi ara', date: '2026-11-20', time: { hours: 21, minutes: 0 }, repeat: 'weekly',
  });
});
test('handles Turkish relative days and half hours', () => {
  assert.deepEqual(parseVoiceTodo('İki gün sonra saat 14.30 toplantı', [], now), {
    title: 'toplantı', date: '2026-11-18', time: { hours: 14, minutes: 30 },
  });
});
test('keeps unrecognized Turkish list instructions in the title', () => {
  assert.deepEqual(parseVoiceTodo('Yarın süt al ve Bilinmeyen listesine ekle', ['Market'], now), {
    title: 'süt al ve Bilinmeyen listesine ekle', date: '2026-11-17',
  });
});
test('supports Turkish dates and bare clock suffixes', () => {
  assert.deepEqual(parseVoiceTodo("25 Kasım 9'da doktora git", [], now), {
    title: 'doktora git', date: '2026-11-25', time: { hours: 9, minutes: 0 },
  });
  assert.deepEqual(parseVoiceTodo('Yarın saat dokuz buçukta süt al', [], now), {
    title: 'süt al', date: '2026-11-17', time: { hours: 9, minutes: 30 },
  });
});
test('removes a Turkish list instruction with its pronoun', () => {
  assert.deepEqual(parseVoiceTodo('Süt alacağım yarın sabah saat dokuzda bunu alışveriş listesine ekle', ['Alışveriş'], now), {
    title: 'Süt alacağım', date: '2026-11-17', time: { hours: 9, minutes: 0 }, list: 'Alışveriş',
  });
});
test('ignores a quantity before the Turkish reminder time', () => {
  assert.deepEqual(parseVoiceTodo("2 litre süt al yarın saat 9'da", [], now), {
    title: '2 litre süt al', date: '2026-11-17', time: { hours: 9, minutes: 0 },
  });
});
test('understands an explicitly next-week Turkish weekday', () => {
  assert.equal(parseVoiceTodo('Gelecek hafta cuma toplantı', [], now).date, '2026-11-27');
  assert.equal(parseVoiceTodo('Haftaya pazartesi toplantı', [], now).date, '2026-11-23');
});
test('extracts a spoken noon alarm and a known list from Turkish speech', () => {
  assert.deepEqual(parseVoiceTodo('Yarın bahçe için tohum al. Öğlen bir alarm kur grocery liste ekle.', ['Grocery'], now), {
    title: 'bahçe için tohum al.', date: '2026-11-17', time: { hours: 12, minutes: 0 }, list: 'Grocery',
  });
});
test('keeps an unknown spoken list instruction available for review', () => {
  assert.deepEqual(parseVoiceTodo('Yarın tohum al öğlen bir alarm kur grocery liste ekle', [], now), {
    title: 'tohum al grocery liste ekle', date: '2026-11-17', time: { hours: 12, minutes: 0 },
  });
});

test('keeps the store, corrects buy, and infers Groceries for a shopping task dated tomorrow', () => {
  assert.deepEqual(parseVoiceTodo('Tomorrow by milk and cheese from sok market', ['House', 'Groceries'], now), {
    title: 'Buy milk and cheese from Şok Market', date: '2026-11-17', list: 'Groceries',
  });
});


test('preserves overflow from long voice titles without cutting words', () => {
  const result = fitVoiceTitle('Existing task', 'with several additional details for the content', 30);
  assert.ok(result.title.length <= 30);
  assert.equal([result.title, result.overflow].join(' '), 'Existing task with several additional details for the content');
  assert.deepEqual(fitVoiceTitle('', 'Short task', 30), { title: 'Short task', overflow: '' });
});


test('does not repeat an existing dictated title while preserving new words', () => {
  assert.deepEqual(fitVoiceTitle('Yarın halıları ser', 'yarın halıları ser.', 100),
    { title: 'yarın halıları ser.', overflow: '' });
  assert.deepEqual(fitVoiceTitle('Halıları ser', 'balkona koy', 100),
    { title: 'Halıları ser balkona koy', overflow: '' });
});


test('replaces the existing dictated phrase when its extracted date was removed', () => {
  assert.deepEqual(fitVoiceTitle('Yarın halıları ser', 'Halıları ser', 100, true),
    { title: 'Halıları ser', overflow: '' });
});
