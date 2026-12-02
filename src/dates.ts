export const CUSTOM_DATE_LABEL = 'Custom date';
export const DATED_DATE_LABEL = 'Dated items';
export const LATER_DATE_LABEL = 'Later';
export const OVERDUE_DATE_LABEL = 'Overdue';
export const SOMEDAY_DATE_LABEL = 'Someday';

export type DateLabelDisplayMode = 'exact' | 'remaining' | 'both';

export type DateDisplayLabelParts = {
  primary: string;
  secondary?: string;
};

export const normalizeDateLabelDisplayMode = (value: unknown): DateLabelDisplayMode => (
  value === 'remaining' || value === 'both' ? value : 'exact'
);

export const DATE_FILTER_PRESETS = [
  'Today',
  'Tomorrow',
  '2 days',
  '3 days',
  '4 days',
  '5 days',
  '7 days',
  '1 month',
  '3 months',
  '6 months',
  '1 year',
  CUSTOM_DATE_LABEL,
  LATER_DATE_LABEL,
] as const;

const DATE_PRESET_LABELS: Record<string, string> = {
  '2 days': '2 days',
  '3 days': '3 days',
  '4 days': '4 days',
  '5 days': '5 days',
  '7 days': '7 days',
  '1 month': '1 month',
  '3 month': '3 months',
  '3 months': '3 months',
  '6 month': '6 months',
  '6 months': '6 months',
  '1 year': '1 year',
  custom: CUSTOM_DATE_LABEL,
  'custom date': CUSTOM_DATE_LABEL,
  dated: DATED_DATE_LABEL,
  'dated items': DATED_DATE_LABEL,
  hasdate: DATED_DATE_LABEL,
  'has date': DATED_DATE_LABEL,
  later: LATER_DATE_LABEL,
  overdue: OVERDUE_DATE_LABEL,
  someday: LATER_DATE_LABEL,
  today: 'Today',
  tomorrow: 'Tomorrow',
  'this week': '2 days',
  thisweek: '2 days',
  'next week': '7 days',
  nextweek: '7 days',
};

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DATE_FORMAT_CACHE_LIMIT = 512;

let cachedMonthDayFormatter: Intl.DateTimeFormat | null | undefined;
let cachedWeekdayMonthDayFormatter: Intl.DateTimeFormat | null | undefined;
let cachedLongMonthFormatter: Intl.DateTimeFormat | null | undefined;
const monthDayLabelCache = new Map<string, string>();
const weekdayMonthDayLabelCache = new Map<string, string>();
const longMonthLabelCache = new Map<number, string>();
const parsedISODateMsCache = new Map<string, number | null>();

const getMonthDayFormatter = (): Intl.DateTimeFormat | null => {
  if (cachedMonthDayFormatter === undefined) {
    cachedMonthDayFormatter = typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function'
      ? new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
      : null;
  }

  return cachedMonthDayFormatter;
};

const getWeekdayMonthDayFormatter = (): Intl.DateTimeFormat | null => {
  if (cachedWeekdayMonthDayFormatter === undefined) {
    cachedWeekdayMonthDayFormatter = typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function'
      ? new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
      : null;
  }

  return cachedWeekdayMonthDayFormatter;
};

const getLongMonthFormatter = (): Intl.DateTimeFormat | null => {
  if (cachedLongMonthFormatter === undefined) {
    cachedLongMonthFormatter = typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function'
      ? new Intl.DateTimeFormat(undefined, { month: 'long' })
      : null;
  }

  return cachedLongMonthFormatter;
};

const formatCachedMonthDay = (date: Date): string => {
  const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
  const cached = monthDayLabelCache.get(key);
  if (cached !== undefined) {
    return cached;
  }

  const formatter = getMonthDayFormatter();
  const formatted = formatter
    ? formatter.format(date)
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (monthDayLabelCache.size >= DATE_FORMAT_CACHE_LIMIT) {
    monthDayLabelCache.clear();
  }
  monthDayLabelCache.set(key, formatted);
  return formatted;
};

const formatCachedWeekdayMonthDay = (date: Date): string => {
  const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
  const cached = weekdayMonthDayLabelCache.get(key);
  if (cached !== undefined) {
    return cached;
  }

  const formatter = getWeekdayMonthDayFormatter();
  const formatted = formatter
    ? formatter.format(date)
    : date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  if (weekdayMonthDayLabelCache.size >= DATE_FORMAT_CACHE_LIMIT) {
    weekdayMonthDayLabelCache.clear();
  }
  weekdayMonthDayLabelCache.set(key, formatted);
  return formatted;
};

export const formatShortMonthDayDate = (date: Date): string => formatCachedMonthDay(date);

const capitalizeWords = (value: string) =>
  value
    .split(/\s+/)
    .map((word) => (
      word ? word.charAt(0).toLocaleUpperCase() + word.slice(1) : word
    ))
    .join(' ');

export const formatDateFilterValue = (value: string): string => {
  const trimmed = value.trim();

  if (!trimmed || isCustomDateLabel(trimmed)) {
    return trimmed;
  }

  return DATE_PRESET_LABELS[trimmed.toLocaleLowerCase()] ?? capitalizeWords(trimmed);
};

export const isCustomDateLabel = (label: string): boolean => ISO_DATE_PATTERN.test(label);

export const toISODateString = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
};

export const parseISODateLabel = (label: string): Date | null => {
  if (!isCustomDateLabel(label)) {
    return null;
  }

  const cachedMs = parsedISODateMsCache.get(label);
  if (cachedMs !== undefined) {
    return cachedMs === null ? null : new Date(cachedMs);
  }

  const year = Number(label.slice(0, 4));
  const month = Number(label.slice(5, 7));
  const day = Number(label.slice(8, 10));
  const date = new Date(year, month - 1, day);

  if (
    date.getFullYear() !== year
    || date.getMonth() !== month - 1
    || date.getDate() !== day
  ) {
    if (parsedISODateMsCache.size >= DATE_FORMAT_CACHE_LIMIT) {
      parsedISODateMsCache.clear();
    }
    parsedISODateMsCache.set(label, null);
    return null;
  }

  if (parsedISODateMsCache.size >= DATE_FORMAT_CACHE_LIMIT) {
    parsedISODateMsCache.clear();
  }
  parsedISODateMsCache.set(label, date.getTime());
  return date;
};

export const formatDateFilterLabel = (label: string): string => {
  const formattedLabel = formatDateFilterValue(label);

  if (formattedLabel === LATER_DATE_LABEL || formattedLabel === CUSTOM_DATE_LABEL) {
    return formattedLabel;
  }

  const customDate = parseISODateLabel(formattedLabel);
  if (customDate) {
    return formatCachedWeekdayMonthDay(customDate);
  }

  return formattedLabel;
};

export const startOfDay = (date: Date): Date => {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);

  return next;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_SORT_LATER_RANK = 8_000_000_000_000_000;
const DATE_SORT_NO_DATE_RANK = DATE_SORT_LATER_RANK + 1;
const RELATIVE_DATE_FILTER_DAY_OFFSETS: Record<string, number> = {
  '2 days': 2,
  '3 days': 3,
  '4 days': 4,
  '5 days': 5,
  '7 days': 7,
  today: 0,
  tomorrow: 1,
  'this week': 2,
  'next week': 7,
};
const RELATIVE_DATE_FILTER_MONTH_OFFSETS: Record<string, number> = {
  '1 month': 1,
  '3 months': 3,
  '6 months': 6,
  '1 year': 12,
};
const EXACT_DATE_FILTER_DAY_OFFSETS: Record<string, number> = {
  today: 0,
  tomorrow: 1,
};

export type DateLabelAnchor = Date | number | null | undefined;

const addDays = (date: Date, days: number): Date => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);

  return next;
};

const addCalendarMonths = (date: Date, months: number): Date => {
  const next = new Date(date);
  const originalDay = next.getDate();

  next.setDate(1);
  next.setMonth(next.getMonth() + months);
  const lastDayOfTargetMonth = new Date(
    next.getFullYear(),
    next.getMonth() + 1,
    0,
  ).getDate();
  next.setDate(Math.min(originalDay, lastDayOfTargetMonth));

  return next;
};

const getDateLabelAnchorDay = (
  anchor: DateLabelAnchor,
  now = new Date(),
): Date => {
  if (anchor instanceof Date && Number.isFinite(anchor.getTime())) {
    return startOfDay(anchor);
  }

  if (typeof anchor === 'number' && Number.isFinite(anchor)) {
    return startOfDay(new Date(anchor));
  }

  return startOfDay(now);
};

export const resolveDateFilterValueDate = (
  label: string,
  now = new Date(),
  anchor?: DateLabelAnchor,
): Date | null => {
  const formattedLabel = formatDateFilterValue(label);

  if (
    !formattedLabel
    || formattedLabel === DATED_DATE_LABEL
    || formattedLabel === OVERDUE_DATE_LABEL
    || formattedLabel === LATER_DATE_LABEL
    || formattedLabel === CUSTOM_DATE_LABEL
  ) {
    return null;
  }

  const customDate = parseISODateLabel(formattedLabel);
  if (customDate) {
    return startOfDay(customDate);
  }

  const dayOffset = RELATIVE_DATE_FILTER_DAY_OFFSETS[formattedLabel.toLocaleLowerCase()];
  if (dayOffset !== undefined) {
    return addDays(getDateLabelAnchorDay(anchor, now), dayOffset);
  }

  const monthOffset = RELATIVE_DATE_FILTER_MONTH_OFFSETS[
    formattedLabel.toLocaleLowerCase()
  ];
  if (monthOffset !== undefined) {
    return addCalendarMonths(getDateLabelAnchorDay(anchor, now), monthOffset);
  }

  return null;
};

export const freezeDateFilterValue = (
  label: string,
  anchor: DateLabelAnchor = new Date(),
): string => {
  const formattedLabel = formatDateFilterValue(label);

  if (!formattedLabel) {
    return '';
  }

  const resolvedDate = resolveDateFilterValueDate(formattedLabel, new Date(), anchor);
  if (resolvedDate) {
    return toISODateString(resolvedDate);
  }

  return formattedLabel;
};

export const getDateFilterSortRank = (
  label: string,
  now = new Date(),
  anchor?: DateLabelAnchor,
): number => {
  const trimmed = label.trim();

  if (!trimmed) {
    return DATE_SORT_NO_DATE_RANK;
  }

  const normalizedLabel = formatDateFilterValue(trimmed).toLocaleLowerCase();

  if (normalizedLabel === LATER_DATE_LABEL.toLocaleLowerCase()) {
    return DATE_SORT_LATER_RANK;
  }

  const resolvedDate = resolveDateFilterValueDate(trimmed, now, anchor);
  if (resolvedDate) {
    return resolvedDate.getTime();
  }

  return DATE_SORT_NO_DATE_RANK;
};

const getDateLabelDayOffset = (
  label: string,
  now = new Date(),
  anchor?: DateLabelAnchor,
): number | null => {
  const formattedLabel = formatDateFilterValue(label);

  if (
    formattedLabel === DATED_DATE_LABEL ||
    formattedLabel === OVERDUE_DATE_LABEL
    || formattedLabel === LATER_DATE_LABEL
    || formattedLabel === CUSTOM_DATE_LABEL
  ) {
    return null;
  }

  const resolvedDate = resolveDateFilterValueDate(formattedLabel, now, anchor);
  if (resolvedDate) {
    return Math.round(
      (resolvedDate.getTime() - startOfDay(now).getTime()) / DAY_MS,
    );
  }

  return null;
};

export const formatRemainingDaysLabel = (
  label: string,
  now = new Date(),
  anchor?: DateLabelAnchor,
): string | null => {
  const formattedLabel = formatDateFilterValue(label);

  if (
    formattedLabel === DATED_DATE_LABEL ||
    formattedLabel === OVERDUE_DATE_LABEL
    || formattedLabel === LATER_DATE_LABEL
    || formattedLabel === CUSTOM_DATE_LABEL
  ) {
    return formattedLabel === CUSTOM_DATE_LABEL ? null : formattedLabel;
  }

  if (
    RELATIVE_DATE_FILTER_MONTH_OFFSETS[formattedLabel.toLocaleLowerCase()] !== undefined
  ) {
    return formattedLabel;
  }

  const dayOffset = getDateLabelDayOffset(label, now, anchor);
  if (dayOffset === null) {
    return null;
  }

  if (dayOffset === 0) {
    return 'Today';
  }

  if (dayOffset === 1) {
    return 'Tomorrow';
  }

  if (dayOffset === -1) {
    return '1 day ago';
  }

  if (dayOffset > 1) {
    return `${dayOffset} days`;
  }

  return `${Math.abs(dayOffset)} days ago`;
};

export const formatOverdueDaysLabel = (
  label: string,
  now = new Date(),
  anchor?: DateLabelAnchor,
): string | null => {
  const dayOffset = getDateLabelDayOffset(label, now, anchor);
  if (dayOffset === null || dayOffset >= 0) {
    return null;
  }

  const overdueDays = Math.abs(dayOffset);
  return `${overdueDays} ${overdueDays === 1 ? 'day' : 'days'} overdue`;
};

const formatSupplementalCalendarDateLabel = (
  label: string,
  now = new Date(),
  anchor?: DateLabelAnchor,
): string | null => {
  const resolvedDate = resolveDateFilterValueDate(label, now, anchor);
  if (!resolvedDate) {
    return null;
  }

  return formatCachedMonthDay(resolvedDate);
};

export const formatDateDisplayLabelParts = (
  label: string,
  mode: DateLabelDisplayMode = 'exact',
  now = new Date(),
  anchor?: DateLabelAnchor,
): DateDisplayLabelParts => {
  if (mode === 'remaining') {
    const remainingLabel = formatRemainingDaysLabel(label, now, anchor);
    if (remainingLabel) {
      return { primary: remainingLabel };
    }
  }

  if (mode === 'both') {
    const remainingLabel = formatRemainingDaysLabel(label, now, anchor);
    if (remainingLabel) {
      const supplementalDateLabel = formatSupplementalCalendarDateLabel(label, now, anchor);
      return supplementalDateLabel
        ? { primary: remainingLabel, secondary: supplementalDateLabel }
        : { primary: remainingLabel };
    }
  }

  return { primary: formatCompactDateFilterLabel(label, now, anchor) };
};

export const formatDateDisplayLabel = (
  label: string,
  mode: DateLabelDisplayMode = 'exact',
  now = new Date(),
  anchor?: DateLabelAnchor,
): string => {
  const parts = formatDateDisplayLabelParts(label, mode, now, anchor);
  return parts.secondary ? `${parts.primary} · ${parts.secondary}` : parts.primary;
};

/** Short labels for list meta and group headers (Today, Yesterday, May 30). */
export const formatCompactDateFilterLabel = (
  label: string,
  now = new Date(),
  anchor?: DateLabelAnchor,
): string => {
  const formattedLabel = formatDateFilterValue(label);

  if (
    formattedLabel === DATED_DATE_LABEL ||
    formattedLabel === OVERDUE_DATE_LABEL
    || formattedLabel === LATER_DATE_LABEL
    || formattedLabel === CUSTOM_DATE_LABEL
  ) {
    return formattedLabel;
  }

  const customDate = parseISODateLabel(formattedLabel);
  const exactDayOffset = EXACT_DATE_FILTER_DAY_OFFSETS[formattedLabel.toLocaleLowerCase()];
  const date = customDate
    ? startOfDay(customDate)
    : exactDayOffset !== undefined
      ? addDays(getDateLabelAnchorDay(anchor, now), exactDayOffset)
      : null;

  if (date) {
    const dayOffset = Math.round(
      (date.getTime() - startOfDay(now).getTime()) / DAY_MS,
    );

    if (dayOffset === 0) {
      return 'Today';
    }

    if (dayOffset === 1) {
      return 'Tomorrow';
    }

    if (dayOffset === -1) {
      return 'Yesterday';
    }

    return formatCachedMonthDay(date);
  }

  return formattedLabel;
};

export const formatCreatedMetaLabel = (createdAt: number): string => {
  const createdDay = startOfDay(new Date(createdAt));
  const dayOffset = Math.round(
    (createdDay.getTime() - startOfDay(new Date()).getTime()) / DAY_MS,
  );

  if (dayOffset === 0) {
    return 'Today';
  }

  if (dayOffset === -1) {
    return 'Yesterday';
  }

  return formatCachedMonthDay(createdDay);
};

export const isDateFilterOverdue = (
  label: string,
  now = new Date(),
  anchor?: DateLabelAnchor,
): boolean => {
  const resolvedDate = resolveDateFilterValueDate(label, now, anchor);
  if (!resolvedDate) {
    return false;
  }

  return resolvedDate.getTime() < startOfDay(now).getTime();
};

export const isDateFilterDueToday = (
  label: string,
  now = new Date(),
  anchor?: DateLabelAnchor,
): boolean => {
  const resolvedDate = resolveDateFilterValueDate(label, now, anchor);
  if (!resolvedDate) {
    return false;
  }

  return resolvedDate.getTime() === startOfDay(now).getTime();
};

export const getInitialDatePickerValue = (dateLabels: string[]): Date => {
  const custom = getSelectedCustomDateLabel(dateLabels);
  if (!custom) {
    return startOfDay(new Date());
  }

  return parseISODateLabel(custom) ?? startOfDay(new Date());
};

export const getSelectedCustomDateLabel = (dateLabels: string[]): string | null => (
  dateLabels.find(isCustomDateLabel) ?? null
);

export const isSameCalendarDay = (a: Date, b: Date): boolean =>
  a.getFullYear() === b.getFullYear()
  && a.getMonth() === b.getMonth()
  && a.getDate() === b.getDate();

const dateFilterValuesResolveToSameDay = (
  firstLabel: string,
  secondLabel: string,
  now = new Date(),
): boolean => {
  const firstDate = resolveDateFilterValueDate(firstLabel, now);
  const secondDate = resolveDateFilterValueDate(secondLabel, now);

  return Boolean(firstDate && secondDate && isSameCalendarDay(firstDate, secondDate));
};

const dateMenuLabelResolvesToDay = (label: string, now = new Date()): boolean =>
  resolveDateFilterValueDate(label, now) !== null;

const customDateMatchesVisibleShortcut = (customDate: string, now = new Date()): boolean =>
  DATE_FILTER_PRESETS.some((label) => (
    label !== CUSTOM_DATE_LABEL &&
    label !== LATER_DATE_LABEL &&
    dateFilterValuesResolveToSameDay(label, customDate, now)
  ));

const getExactDateFilterValueDate = (
  label: string,
  now = new Date(),
  anchor?: DateLabelAnchor,
): Date | null => {
  const formattedLabel = formatDateFilterValue(label);
  const customDate = parseISODateLabel(formattedLabel);
  if (customDate) {
    return startOfDay(customDate);
  }

  const dayOffset = EXACT_DATE_FILTER_DAY_OFFSETS[formattedLabel.toLocaleLowerCase()];
  if (dayOffset === undefined) {
    return null;
  }

  return addDays(getDateLabelAnchorDay(anchor, now), dayOffset);
};

export const isLaterDateFilterValue = (
  label: string,
  now = new Date(),
  anchor?: DateLabelAnchor,
): boolean => {
  const formattedLabel = formatDateFilterValue(label);

  if (formattedLabel === LATER_DATE_LABEL) {
    return true;
  }

  const resolvedDate = resolveDateFilterValueDate(formattedLabel, now, anchor);
  if (resolvedDate) {
    return resolvedDate.getTime() > startOfDay(now).getTime();
  }

  return false;
};

export const dateFilterValueMatches = (
  todoDateLabel: string,
  selectedDateLabel: string,
  now = new Date(),
  todoDateAnchor?: DateLabelAnchor,
): boolean => {
  const todoDateValue = formatDateFilterValue(todoDateLabel);
  const selectedDateValue = formatDateFilterValue(selectedDateLabel);

  if (!todoDateValue || !selectedDateValue || selectedDateValue === CUSTOM_DATE_LABEL) {
    return false;
  }

  if (selectedDateValue === DATED_DATE_LABEL) {
    return true;
  }

  if (selectedDateValue === OVERDUE_DATE_LABEL) {
    return isDateFilterOverdue(todoDateValue, now, todoDateAnchor);
  }

  if (selectedDateValue === LATER_DATE_LABEL) {
    return isLaterDateFilterValue(todoDateValue, now, todoDateAnchor);
  }

  const selectedExactDate = getExactDateFilterValueDate(selectedDateValue, now);
  const todoExactDate = getExactDateFilterValueDate(todoDateValue, now, todoDateAnchor);

  if (selectedExactDate || todoExactDate) {
    return Boolean(
      selectedExactDate
      && todoExactDate
      && isSameCalendarDay(todoExactDate, selectedExactDate),
    );
  }

  return todoDateValue === selectedDateValue;
};

export const todoMatchesSelectedDateFilters = (
  todoDateLabels: string[],
  selectedDateLabels: string[],
  now = new Date(),
  todoDateAnchor?: DateLabelAnchor,
): boolean => {
  if (selectedDateLabels.length === 0) {
    return true;
  }

  return selectedDateLabels.some((selectedLabel) =>
    todoDateLabels.some((todoLabel) =>
      dateFilterValueMatches(todoLabel, selectedLabel, now, todoDateAnchor),
    ),
  );
};

export const isDateMenuItemSelected = (
  menuLabel: string,
  dateLabels: string[],
  now = new Date(),
): boolean => {
  const formattedMenuLabel = formatDateFilterValue(menuLabel);
  if (dateLabels.some((label) => formatDateFilterValue(label) === formattedMenuLabel)) {
    return true;
  }

  if (formattedMenuLabel === CUSTOM_DATE_LABEL) {
    const customDate = getSelectedCustomDateLabel(dateLabels);
    return Boolean(customDate && !customDateMatchesVisibleShortcut(customDate, now));
  }

  if (!dateMenuLabelResolvesToDay(formattedMenuLabel, now)) {
    return false;
  }

  return dateLabels.some((label) =>
    dateFilterValuesResolveToSameDay(formattedMenuLabel, label, now),
  );
};

export const getDateMenuItemDisplayLabel = (
  menuLabel: string,
  dateLabels: string[],
  mode: DateLabelDisplayMode = 'exact',
  now = new Date(),
): string => {
  const formattedMenuLabel = formatDateFilterValue(menuLabel);

  if (formattedMenuLabel === CUSTOM_DATE_LABEL) {
    const customDate = getSelectedCustomDateLabel(dateLabels);
    if (customDate && !customDateMatchesVisibleShortcut(customDate, now)) {
      if (mode === 'remaining') {
        const remainingLabel = formatRemainingDaysLabel(customDate, now);
        if (remainingLabel) {
          return remainingLabel;
        }
      }

      if (mode === 'both') {
        return formatDateDisplayLabel(customDate, mode, now);
      }

      const compactLabel = formatCompactDateFilterLabel(customDate, now);
      if (compactLabel === 'Today' || compactLabel === 'Tomorrow' || compactLabel === 'Yesterday') {
        return compactLabel;
      }

      return formatDateFilterLabel(customDate);
    }
  }

  if (mode === 'remaining' || mode === 'both') {
    return formatDateDisplayLabel(menuLabel, mode, now);
  }

  return formatDateFilterLabel(menuLabel);
};

export const getDateMenuClearValue = (
  menuLabel: string,
  dateLabels: string[],
  now = new Date(),
): string | null => {
  const formattedMenuLabel = formatDateFilterValue(menuLabel);

  if (formattedMenuLabel === CUSTOM_DATE_LABEL) {
    const customDate = getSelectedCustomDateLabel(dateLabels);
    return customDate && !customDateMatchesVisibleShortcut(customDate, now)
      ? customDate
      : null;
  }

  return dateLabels.find((label) =>
    formatDateFilterValue(label) === formattedMenuLabel ||
    (
      dateMenuLabelResolvesToDay(formattedMenuLabel, now) &&
      dateFilterValuesResolveToSameDay(formattedMenuLabel, label, now)
    ),
  ) ?? null;
};

export const getDateMenuColorLookupValue = (menuLabel: string, dateLabels: string[]): string => {
  const formattedMenuLabel = formatDateFilterValue(menuLabel);
  if (
    formattedMenuLabel === CUSTOM_DATE_LABEL &&
    dateLabels.some((label) => (
      isCustomDateLabel(label) && !customDateMatchesVisibleShortcut(label)
    ))
  ) {
    return CUSTOM_DATE_LABEL;
  }

  return formattedMenuLabel;
};

export const getDateMenuItemsForDateLabels = (
  menuLabels: string[],
  dateLabels: string[],
  now = new Date(),
  options: { sortSelectedCustomDate?: boolean } = {},
): string[] => {
  const customDate = getSelectedCustomDateLabel(dateLabels);
  if (!customDate) {
    return menuLabels;
  }

  const matchingShortcut = menuLabels.some((label) => {
    const formattedLabel = formatDateFilterValue(label);
    return (
      dateMenuLabelResolvesToDay(formattedLabel, now) &&
      dateFilterValuesResolveToSameDay(formattedLabel, customDate, now)
    );
  });
  const visibleMenuLabels = menuLabels;

  if (
    matchingShortcut ||
    !options.sortSelectedCustomDate ||
    !visibleMenuLabels.includes(CUSTOM_DATE_LABEL)
  ) {
    return visibleMenuLabels;
  }

  const getSortableDateRank = (label: string): number | null => {
    const formattedLabel = formatDateFilterValue(label);

    if (formattedLabel === CUSTOM_DATE_LABEL) {
      return getDateFilterSortRank(customDate, now);
    }

    if (formattedLabel === LATER_DATE_LABEL) {
      return DATE_SORT_LATER_RANK;
    }

    const resolvedDate = resolveDateFilterValueDate(formattedLabel, now);
    return resolvedDate ? resolvedDate.getTime() : null;
  };

  return visibleMenuLabels
    .map((label, index) => ({
      index,
      label,
      rank: getSortableDateRank(label),
    }))
    .sort((first, second) => {
      if (first.rank === null && second.rank === null) {
        return first.index - second.index;
      }

      if (first.rank === null) {
        return 1;
      }

      if (second.rank === null) {
        return -1;
      }

      return first.rank - second.rank || first.index - second.index;
    })
    .map((item) => item.label);
};

const addCalendarDays = (date: Date, days: number): Date => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return startOfDay(next);
};

export const getISOWeekNumber = (date: Date): number => {
  const target = startOfDay(date);
  target.setDate(target.getDate() + 3 - ((target.getDay() + 6) % 7));
  const weekYear = target.getFullYear();
  const firstThursday = new Date(weekYear, 0, 4);
  const diff = target.getTime() - firstThursday.getTime();
  return 1 + Math.round(diff / (7 * 24 * 60 * 60 * 1000));
};

export type CalendarCell = {
  date: Date;
  inCurrentMonth: boolean;
};

export const buildCalendarMonthGrid = (visibleMonth: Date): CalendarCell[][] => {
  const year = visibleMonth.getFullYear();
  const month = visibleMonth.getMonth();
  const firstOfMonth = new Date(year, month, 1);
  const startOffset = (firstOfMonth.getDay() + 6) % 7;
  const gridStart = addCalendarDays(firstOfMonth, -startOffset);

  const weeks: CalendarCell[][] = [];
  let cursor = new Date(gridStart);

  for (let week = 0; week < 6; week += 1) {
    const row: CalendarCell[] = [];
    for (let day = 0; day < 7; day += 1) {
      row.push({
        date: new Date(cursor),
        inCurrentMonth: cursor.getMonth() === month,
      });
      cursor = addCalendarDays(cursor, 1);
    }
    weeks.push(row);
  }

  return weeks;
};

export const formatCalendarMonthTitle = (date: Date): string => {
  const month = date.getMonth();
  const cached = longMonthLabelCache.get(month);
  if (cached !== undefined) {
    return cached;
  }

  const formatter = getLongMonthFormatter();
  const formatted = formatter
    ? formatter.format(date)
    : date.toLocaleDateString(undefined, { month: 'long' });
  longMonthLabelCache.set(month, formatted);
  return formatted;
};
