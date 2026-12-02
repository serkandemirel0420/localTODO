import { formatShortMonthDayDate, startOfDay, toISODateString } from './dates';
import { type FilterColorKey } from './filterColors';

export type MetaTagKey = 'createdAt' | 'date' | 'list' | 'priority' | 'tags';

export type HiddenMetaTagKind = FilterColorKey | 'created';

export type MetaTagVisibility = Record<MetaTagKey, boolean>;

export const META_TAG_KEYS: MetaTagKey[] = ['date', 'list', 'tags', 'priority', 'createdAt'];

export const META_TAG_LABELS: Record<MetaTagKey, string> = {
  createdAt: 'Created',
  date: 'Date',
  list: 'List',
  priority: 'Priority',
  tags: 'Tags',
};

export const DEFAULT_META_TAG_VISIBILITY: MetaTagVisibility = {
  createdAt: false,
  date: true,
  list: true,
  priority: false,
  tags: true,
};

export const cloneMetaTagVisibility = (
  visibility: MetaTagVisibility = DEFAULT_META_TAG_VISIBILITY,
): MetaTagVisibility => ({
  createdAt: visibility.createdAt,
  date: visibility.date,
  list: visibility.list,
  priority: visibility.priority,
  tags: visibility.tags,
});

export const normalizeMetaTagVisibility = (value: unknown): MetaTagVisibility => {
  if (typeof value !== 'object' || value === null) {
    return cloneMetaTagVisibility();
  }

  const record = value as Partial<Record<MetaTagKey, unknown>>;

  return {
    createdAt: record.createdAt === true,
    date: record.date !== false,
    list: record.list !== false,
    priority: record.priority === true,
    tags: record.tags !== false,
  };
};

export const metaTagVisibilityMatchesDefault = (visibility: MetaTagVisibility) =>
  META_TAG_KEYS.every((key) => visibility[key] === DEFAULT_META_TAG_VISIBILITY[key]);

export const metaTagVisibilityEqual = (
  left: MetaTagVisibility,
  right: MetaTagVisibility,
) => META_TAG_KEYS.every((key) => left[key] === right[key]);

export const applyHiddenMetaTagKinds = (
  visibility: MetaTagVisibility,
  hiddenKinds: readonly HiddenMetaTagKind[],
): MetaTagVisibility => {
  if (hiddenKinds.length === 0) {
    return visibility;
  }

  return {
    createdAt: visibility.createdAt && !hiddenKinds.includes('created'),
    date: visibility.date && !hiddenKinds.includes('date'),
    list: visibility.list && !hiddenKinds.includes('list'),
    priority: visibility.priority && !hiddenKinds.includes('priority'),
    tags: visibility.tags,
  };
};

export const formatMetaTagVisibilitySummary = (visibility: MetaTagVisibility) => {
  const enabledLabels = META_TAG_KEYS
    .filter((key) => visibility[key])
    .map((key) => META_TAG_LABELS[key]);

  if (enabledLabels.length === 0) {
    return 'None';
  }

  if (enabledLabels.length <= 3) {
    return enabledLabels.join(', ');
  }

  return `${enabledLabels.length} shown`;
};

let cachedCreatedAtTodayStartMs = 0;
let cachedCreatedAtTomorrowStartMs = 0;
let cachedCreatedAtYesterdayStartMs = 0;

const getCreatedAtDayBounds = () => {
  const nowMs = Date.now();
  if (nowMs >= cachedCreatedAtTodayStartMs && nowMs < cachedCreatedAtTomorrowStartMs) {
    return {
      todayStartMs: cachedCreatedAtTodayStartMs,
      yesterdayStartMs: cachedCreatedAtYesterdayStartMs,
    };
  }

  const today = startOfDay(new Date(nowMs));
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

  cachedCreatedAtTodayStartMs = today.getTime();
  cachedCreatedAtTomorrowStartMs = tomorrow.getTime();
  cachedCreatedAtYesterdayStartMs = yesterday.getTime();

  return {
    todayStartMs: cachedCreatedAtTodayStartMs,
    yesterdayStartMs: cachedCreatedAtYesterdayStartMs,
  };
};

export const formatCreatedAtMetaLabel = (createdAt: number) => {
  const { todayStartMs, yesterdayStartMs } = getCreatedAtDayBounds();

  if (createdAt >= todayStartMs && createdAt < cachedCreatedAtTomorrowStartMs) {
    return 'Created today';
  }

  if (createdAt >= yesterdayStartMs && createdAt < todayStartMs) {
    return 'Created yesterday';
  }

  return `Created ${formatShortMonthDayDate(new Date(createdAt))}`;
};

export const getCreatedAtMetaLookupValue = (createdAt: number) =>
  toISODateString(new Date(createdAt));
