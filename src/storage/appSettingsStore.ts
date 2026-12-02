import { normalizeRoutineNotificationText } from '../routineNotificationText';
import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  cloneFilterColors,
  normalizeFilterColors,
  type FilterColorSettings,
} from '../filterColors';
import {
  normalizeDateLabelDisplayMode,
  type DateLabelDisplayMode,
} from '../dates';
import {
  cloneMetaTagVisibility,
  normalizeMetaTagVisibility,
  type MetaTagVisibility,
} from '../metaTags';
import {
  normalizeMaterialCommunityIconName,
  resolveMaterialCommunityIconName,
} from '../materialCommunityIconNames';
import { ensureListMenuTreeCoversPresetLists } from '../listPresetIntegrity';
import {
  cloneDeletedTodos,
  cloneTodo,
  cloneTodoFilters,
  formatListLabel,
  normalizeTodoTags,
  normalizeDeletedTodos,
  normalizeTodo,
  normalizeTodoFilters,
  pruneTodoFilters,
  type DeletedTodo,
  type Todo,
  type TodoFilters,
} from '../todos';

const STORAGE_KEY = 'local-todo.settings.v1';

export const DEFAULT_WIDGET_NEW_ITEM_LIST = 'INDEX';

export type ListOrderMode = 'alphabetical' | 'manual';
export type TodoGroupMode = 'date' | 'list' | 'none' | 'priority' | 'status';
export type TodoSortMode =
  | 'alphabetical'
  | 'date'
  | 'newest'
  | 'oldest'
  | 'priority'
  | 'priorityDate';

export type StoredListMenuNode = {
  label: string;
  iconName?: string;
  showInNavbar?: boolean;
  searchKeywords?: string;
  children?: StoredListMenuNode[];
  sortMode?: TodoSortMode;
  groupMode?: TodoGroupMode;
  subsectionSortMode?: TodoSortMode;
  subsectionGroupMode?: TodoGroupMode;
};

export type ActiveListDisplaySettings = {
  listLabel: string | null;
  isSubsectionView: boolean;
  sortMode: TodoSortMode;
  groupMode: TodoGroupMode;
};

export type StoredMenuPreset = {
  id: string;
  label: string;
  searchKeywords?: string;
  metaTagVisibility?: MetaTagVisibility;
  filters: TodoFilters;
  requiredFilters: TodoFilters;
  avoidedFilters: TodoFilters;
  listOrderMode: ListOrderMode;
  todoGroupMode: TodoGroupMode;
  todoSortMode: TodoSortMode;
  createdAt: number;
  sections?: StoredMenuPresetSection[];
};

// Preset sections are user-created subviews under a saved preset. They must
// round-trip like presets instead of being regenerated from starter defaults.
export type StoredMenuPresetSection = {
  id: string;
  label: string;
  metaTagVisibility?: MetaTagVisibility;
  filters: TodoFilters;
  requiredFilters: TodoFilters;
  avoidedFilters: TodoFilters;
  listOrderMode: ListOrderMode;
  todoGroupMode: TodoGroupMode;
  todoSortMode: TodoSortMode;
  createdAt: number;
};

export const QUICK_PRESET_NAV_SLOT_COUNT = 10;
export const QUICK_PRESET_NAV_MAX_SLOT_COUNT = 50;
export const QUICK_PRESET_DEFAULTS_VERSION = 7;
export const APP_HISTORY_LIMIT = 10;
export type QuickPresetNavPresetIds = Array<string | null>;
export type QuickPresetNavIconNames = string[];

export type FilterMenuShortcutKey = 'date' | 'list' | 'priority' | 'tag';
export type FilterMenuShortcut = {
  filterKey: FilterMenuShortcutKey;
  value: string;
};

export const FILTER_MENU_SHORTCUT_NONE_VALUE = '__none__';
export const DEFAULT_FILTER_MENU_SHORTCUTS: FilterMenuShortcut[] = [
  { filterKey: 'date', value: 'Today' },
  { filterKey: 'date', value: 'Tomorrow' },
  { filterKey: 'date', value: FILTER_MENU_SHORTCUT_NONE_VALUE },
];

const isFilterMenuShortcutKey = (value: unknown): value is FilterMenuShortcutKey => (
  value === 'date' || value === 'list' || value === 'priority' || value === 'tag'
);

export const normalizeFilterMenuShortcuts = (
  value: unknown,
  fallback: FilterMenuShortcut[] = DEFAULT_FILTER_MENU_SHORTCUTS,
): FilterMenuShortcut[] => {
  if (!Array.isArray(value)) {
    return fallback.map((shortcut) => ({ ...shortcut }));
  }

  const seen = new Set<string>();
  const shortcuts: FilterMenuShortcut[] = [];

  value.forEach((item) => {
    if (
      typeof item !== 'object'
      || item === null
      || !isFilterMenuShortcutKey((item as Record<string, unknown>).filterKey)
    ) {
      return;
    }

    const shortcutRecord = item as Record<string, unknown>;
    const filterKey = shortcutRecord.filterKey as FilterMenuShortcutKey;
    const shortcutValue = typeof shortcutRecord.value === 'string'
      ? shortcutRecord.value.trim()
      : '';
    if (!shortcutValue) {
      return;
    }

    const id = `${filterKey}\u0000${shortcutValue}`;
    if (seen.has(id)) {
      return;
    }

    seen.add(id);
    shortcuts.push({ filterKey, value: shortcutValue });
  });

  return shortcuts;
};

export const cloneFilterMenuShortcuts = (
  shortcuts: FilterMenuShortcut[],
): FilterMenuShortcut[] => normalizeFilterMenuShortcuts(shortcuts, []);

export const DEFAULT_QUICK_PRESET_NAV_ICON_NAMES: QuickPresetNavIconNames = [
  'horse-variant',
  'rabbit-variant',
  'emoticon-happy-outline',
  'owl',
  'turtle',
  'star-four-points',
  'paw',
  'fruit-grapes',
  'bird',
  'fish',
  'airplane',
  'rabbit-variant',
];

type RecoveredPresetDefinition = {
  id: string;
  label: string;
  createdAt: number;
  filters?: Partial<TodoFilters>;
  requiredFilters?: Partial<TodoFilters>;
  avoidedFilters?: Partial<TodoFilters>;
  priorityMetaTag?: boolean;
  tagsMetaTag?: boolean;
  todoGroupMode: TodoGroupMode;
  todoSortMode: TodoSortMode;
};

const createRecoveredPresetFilters = (
  filters: Partial<TodoFilters> = {},
): TodoFilters => ({
  date: [...(filters.date ?? [])],
  list: [...(filters.list ?? [])],
  priority: [...(filters.priority ?? [])],
  reminder: [...(filters.reminder ?? [])],
  tag: [...(filters.tag ?? [])],
});

const createRecoveredPreset = (
  definition: RecoveredPresetDefinition,
): StoredMenuPreset => ({
  id: definition.id,
  label: definition.label,
  metaTagVisibility: {
    createdAt: false,
    date: true,
    list: true,
    priority: definition.priorityMetaTag === true,
    tags: definition.tagsMetaTag !== false,
  },
  filters: createRecoveredPresetFilters(definition.filters),
  requiredFilters: createRecoveredPresetFilters(definition.requiredFilters),
  avoidedFilters: createRecoveredPresetFilters(definition.avoidedFilters),
  listOrderMode: 'alphabetical',
  todoGroupMode: definition.todoGroupMode,
  todoSortMode: definition.todoSortMode,
  createdAt: definition.createdAt,
});

// Recovered byte-for-byte from the last intact on-device settings database.
// This is used only to repair the empty preset state produced by defaults v3/v4.
const RECOVERED_QUICK_MENU_PRESETS: StoredMenuPreset[] = [
  createRecoveredPreset({
    id: 'starter-today',
    label: 'Lists',
    createdAt: 6,
    todoGroupMode: 'list',
    todoSortMode: 'date',
  }),
  createRecoveredPreset({
    id: 'starter-tomorrow',
    label: 'Tomorrow',
    createdAt: 7,
    filters: { date: ['Tomorrow'] },
    todoGroupMode: 'date',
    todoSortMode: 'date',
  }),
  createRecoveredPreset({
    id: 'starter-high',
    label: 'High',
    createdAt: 8,
    todoGroupMode: 'none',
    todoSortMode: 'newest',
  }),
  createRecoveredPreset({
    id: 'starter-later',
    label: 'Later',
    createdAt: 9,
    filters: { date: ['Later'] },
    todoGroupMode: 'date',
    todoSortMode: 'date',
  }),
  createRecoveredPreset({
    id: 'starter-newest',
    label: 'Newest',
    createdAt: 10,
    todoGroupMode: 'none',
    todoSortMode: 'newest',
  }),
  createRecoveredPreset({
    id: 'starter-status',
    label: 'Status',
    createdAt: 1,
    filters: { list: ['Ideas'] },
    todoGroupMode: 'status',
    todoSortMode: 'date',
  }),
  createRecoveredPreset({
    id: 'starter-priority',
    label: 'Priority',
    createdAt: 2,
    todoGroupMode: 'priority',
    todoSortMode: 'priority',
  }),
  createRecoveredPreset({
    id: 'starter-repeating',
    label: 'Repeating',
    createdAt: 3,
    filters: {
      date: ['Overdue', 'Tomorrow', 'Today', '2 days'],
      reminder: ['filter:repeating-items'],
    },
    requiredFilters: { reminder: ['filter:repeating-items'] },
    todoGroupMode: 'date',
    todoSortMode: 'date',
  }),
  createRecoveredPreset({
    id: 'starter-lists',
    label: 'Lists',
    createdAt: 4,
    todoGroupMode: 'list',
    todoSortMode: 'date',
  }),
  createRecoveredPreset({
    id: 'starter-date',
    label: 'Date',
    createdAt: 5,
    filters: {
      date: ['Overdue', 'Today', 'Tomorrow', '2 days', '7 days', 'Later'],
    },
    avoidedFilters: { reminder: ['filter:repeating-items'] },
    todoGroupMode: 'date',
    todoSortMode: 'date',
  }),
  createRecoveredPreset({
    id: 'preset-1780583217304-dnk5q75r9sr',
    label: 'list',
    createdAt: 1780583217304,
    todoGroupMode: 'list',
    todoSortMode: 'date',
  }),
  createRecoveredPreset({
    id: 'preset-1780585551627-le19shjxjr8',
    label: 'date',
    createdAt: 1780585551627,
    todoGroupMode: 'date',
    todoSortMode: 'newest',
  }),
  createRecoveredPreset({
    id: 'preset-1781857747926-ste0pcyfzlc',
    label: 'Repeating',
    createdAt: 1781857747926,
    filters: {
      reminder: ['filter:repeating-items'],
      tag: ['Repeating'],
    },
    requiredFilters: { tag: ['Repeating'] },
    todoGroupMode: 'date',
    todoSortMode: 'priorityDate',
  }),
  createRecoveredPreset({
    id: 'preset-1781857863307-sbo21x7wf1j',
    label: 'By Date',
    createdAt: 1781857863307,
    filters: {
      date: ['Overdue', 'Dated items', 'Today', 'Tomorrow', '2 days', '7 days', 'Later'],
      reminder: ['filter:repeating-items'],
    },
    avoidedFilters: { tag: ['Repeating'] },
    priorityMetaTag: true,
    todoGroupMode: 'date',
    todoSortMode: 'date',
  }),
  createRecoveredPreset({
    id: 'preset-1781858007538-s9gmb53wr7g',
    label: 'Lists',
    createdAt: 1781858007538,
    priorityMetaTag: true,
    todoGroupMode: 'list',
    todoSortMode: 'newest',
  }),
  createRecoveredPreset({
    id: 'preset-1781858020211-3hzn130jxf8',
    label: 'Lists',
    createdAt: 1781858020211,
    priorityMetaTag: true,
    todoGroupMode: 'list',
    todoSortMode: 'newest',
  }),
  createRecoveredPreset({
    id: 'preset-1781864080867-q9guybwjsqb',
    label: 'Lists',
    createdAt: 1781864080867,
    priorityMetaTag: true,
    todoGroupMode: 'list',
    todoSortMode: 'newest',
  }),
  createRecoveredPreset({
    id: 'preset-1781871610196-natm3bzg69a',
    label: 'Lists',
    createdAt: 1781871610196,
    todoGroupMode: 'list',
    todoSortMode: 'newest',
  }),
  createRecoveredPreset({
    id: 'preset-1781979988650-a049cydr5a6',
    label: 'All',
    createdAt: 1781979988650,
    priorityMetaTag: true,
    todoGroupMode: 'none',
    todoSortMode: 'newest',
  }),
  createRecoveredPreset({
    id: 'preset-1781997348646-35hhsra989c',
    label: 'Newest',
    createdAt: 1781997348646,
    priorityMetaTag: true,
    todoGroupMode: 'none',
    todoSortMode: 'newest',
  }),
  createRecoveredPreset({
    id: 'preset-1782009420419-rzaapf2e2m8',
    label: 'by datejdjd',
    createdAt: 1782009420419,
    filters: {
      date: ['Overdue', 'Dated items', 'Tomorrow', 'Today', '2 days', '7 days'],
    },
    avoidedFilters: { reminder: ['filter:repeating-items'] },
    priorityMetaTag: true,
    todoGroupMode: 'date',
    todoSortMode: 'date',
  }),
  createRecoveredPreset({
    id: 'preset-1782069327663-6x0a0oyrfdh',
    label: 'Ideas',
    createdAt: 1782069327663,
    filters: { list: ['Ideas'] },
    todoGroupMode: 'none',
    todoSortMode: 'newest',
  }),
  createRecoveredPreset({
    id: 'preset-1782069354727-ahux26w8j6e',
    label: 'Meditation Ideas',
    createdAt: 1782069354727,
    filters: { list: ['Meditation Idea'] },
    todoGroupMode: 'none',
    todoSortMode: 'newest',
  }),
  createRecoveredPreset({
    id: 'preset-1782080918057-pptfvvwdvns',
    label: 'Trading',
    createdAt: 1782080918057,
    filters: { list: ['Trading'] },
    priorityMetaTag: true,
    tagsMetaTag: false,
    todoGroupMode: 'date',
    todoSortMode: 'priorityDate',
  }),
  createRecoveredPreset({
    id: 'preset-1782165642000-lj0dzhdc2d',
    label: 'Research',
    createdAt: 1782165642000,
    filters: { list: ['Research'], tag: ['Research'] },
    priorityMetaTag: true,
    todoGroupMode: 'none',
    todoSortMode: 'date',
  }),
  createRecoveredPreset({
    id: 'preset-1782224279247-pd6dq2sb10d',
    label: 'Errands',
    createdAt: 1782224279247,
    filters: { list: ['Errands'] },
    priorityMetaTag: true,
    todoGroupMode: 'none',
    todoSortMode: 'date',
  }),
  createRecoveredPreset({
    id: 'preset-1782423450992-usi8j5r80v',
    label: 'Notes',
    createdAt: 1782423450992,
    filters: { list: ['Notes'] },
    priorityMetaTag: true,
    todoGroupMode: 'date',
    todoSortMode: 'date',
  }),
  createRecoveredPreset({
    id: 'preset-1783679944893-0ljisb78lyae',
    label: 'Routines',
    createdAt: 1783679944893,
    filters: {
      reminder: ['filter:habit-items'],
    },
    priorityMetaTag: true,
    todoGroupMode: 'none',
    todoSortMode: 'date',
  }),
  createRecoveredPreset({
    id: 'preset-1784793106602-gqblxr3codr',
    label: 'INBOX',
    createdAt: 1784793106602,
    filters: { list: ['INBOX'] },
    priorityMetaTag: true,
    todoGroupMode: 'none',
    todoSortMode: 'date',
  }),
];

const RECOVERED_QUICK_PRESET_NAV_PRESET_IDS: QuickPresetNavPresetIds = [
  'preset-1781997348646-35hhsra989c',
  'preset-1784793106602-gqblxr3codr',
  'preset-1781857747926-ste0pcyfzlc',
  'preset-1781857863307-sbo21x7wf1j',
  'starter-today',
  'preset-1782069327663-6x0a0oyrfdh',
  'preset-1782069354727-ahux26w8j6e',
  'preset-1782165642000-lj0dzhdc2d',
  'preset-1782224279247-pd6dq2sb10d',
  'preset-1782423450992-usi8j5r80v',
  'preset-1783679944893-0ljisb78lyae',
  'preset-1784793106602-gqblxr3codr',
];

const RECOVERED_QUICK_PRESET_NAV_ICON_NAMES: QuickPresetNavIconNames = [
  ...DEFAULT_QUICK_PRESET_NAV_ICON_NAMES,
];

const DEFAULT_QUICK_MENU_PRESETS: StoredMenuPreset[] = RECOVERED_QUICK_MENU_PRESETS;

export const DEFAULT_QUICK_PRESET_NAV_PRESET_IDS: QuickPresetNavPresetIds =
  RECOVERED_QUICK_PRESET_NAV_PRESET_IDS;

const UNINTENDED_RECOVERY_PRESET_IDS = [
  'starter-status',
  'starter-priority',
  'starter-repeating',
  'starter-lists',
  'starter-date',
] as const;

const hasUnintendedRecoveryPresetConfiguration = (
  menuPresets: StoredMenuPreset[],
  quickPresetNavPresetIds: QuickPresetNavPresetIds,
) => (
  menuPresets.length === UNINTENDED_RECOVERY_PRESET_IDS.length &&
  quickPresetNavPresetIds.length === UNINTENDED_RECOVERY_PRESET_IDS.length &&
  UNINTENDED_RECOVERY_PRESET_IDS.every((presetId, index) => (
    menuPresets[index]?.id === presetId && quickPresetNavPresetIds[index] === presetId
  ))
);

const LEGACY_HABIT_PRESET_ID = 'preset-1783679944893-0ljisb78lyae';
const migrateLegacyRoutinePreset = (presets: StoredMenuPreset[]): StoredMenuPreset[] => (
  presets.map((preset) => {
    const label = preset.label.trim().toLocaleLowerCase();
    if (
      preset.id !== LEGACY_HABIT_PRESET_ID ||
      (label !== 'habbit' && label !== 'habit') ||
      !preset.filters.reminder.includes('filter:habit-items')
    ) {
      return preset;
    }

    return {
      ...preset,
      label: 'Routines',
      searchKeywords: [preset.searchKeywords, 'routine routines habit habits practice']
        .filter(Boolean)
        .join(' '),
      filters: {
        ...cloneTodoFilters(preset.filters),
        list: [],
      },
    };
  })
);

const LEGACY_REDUNDANT_LIST_GROUP_PRESET_IDS = new Set([
  'preset-1782069327663-6x0a0oyrfdh',
  'preset-1782069354727-ahux26w8j6e',
]);
const migrateRedundantListGroupPresets = (
  presets: StoredMenuPreset[],
): StoredMenuPreset[] => presets.map((preset) => {
  if (
    !LEGACY_REDUNDANT_LIST_GROUP_PRESET_IDS.has(preset.id) ||
    preset.todoGroupMode !== 'list' ||
    preset.filters.list.length !== 1
  ) {
    return preset;
  }

  return {
    ...preset,
    todoGroupMode: 'none',
  };
});

export type FilterConfigExpandedSections = {
  lists: boolean;
  tags: boolean;
  priority: boolean;
  date: boolean;
  sort: boolean;
  group: boolean;
  metaTags: boolean;
};

export type FilterConfigUiState = {
  expandedSections: FilterConfigExpandedSections;
  scrollOffsetY: number | null;
};

export type AppHistorySnapshot = {
  customTags: string[];
  dateLabelDisplayMode: DateLabelDisplayMode;
  deletedTodos: DeletedTodo[];
  filterMenuShortcuts: FilterMenuShortcut[];
  filterColors: FilterColorSettings;
  googleDriveBackupEnabled: boolean;
  habitNotificationsPaused: boolean;
  habitQuietHoursEnabled: boolean;
  habitNotificationText: string;
  hideDoneTodos: boolean;
  lastCreateTodoFilters: TodoFilters;
  listMenuTree: StoredListMenuNode[];
  listOrderMode: ListOrderMode;
  menuPresets: StoredMenuPreset[];
  metaTagVisibility: MetaTagVisibility;
  presetLabelTagsSeeded: boolean;
  quickPresetNavIconNames: QuickPresetNavIconNames;
  quickPresetNavPresetIds: QuickPresetNavPresetIds;
  avoidedFilters: TodoFilters;
  requiredFilters: TodoFilters;
  selectedFilters: TodoFilters;
  showOverdueMetaTags: boolean;
  todoGroupMode: TodoGroupMode;
  todoSortMode: TodoSortMode;
  todos: Todo[];
};

export type AppHistoryEntry = {
  id: number;
  label: string;
  snapshot: AppHistorySnapshot;
};

export type AppHistoryState = {
  redo: AppHistoryEntry[];
  undo: AppHistoryEntry[];
};

export const DEFAULT_LIST_MENU_TREE: StoredListMenuNode[] = [
  { label: DEFAULT_WIDGET_NEW_ITEM_LIST },
  { label: 'Inbox' },
  { label: 'Today' },
  { label: 'Upcoming' },
  { label: 'Priority' },
  { label: 'Work' },
  { label: 'Personal' },
  { label: 'Home' },
  { label: 'Errands' },
  { label: 'Shopping' },
  { label: 'Ideas' },
  { label: 'Reading' },
  { label: 'Calls' },
  { label: 'Waiting' },
  { label: 'Someday' },
  { label: 'Projects' },
  { label: 'Health' },
  { label: 'Finance' },
  { label: 'Travel' },
  { label: 'Archive' },
];

export const DEFAULT_FILTER_CONFIG_UI_STATE: FilterConfigUiState = {
  expandedSections: {
    lists: true,
    tags: false,
    priority: false,
    date: true,
    sort: false,
    group: false,
    metaTags: false,
  },
  scrollOffsetY: null,
};

export type { DateLabelDisplayMode };

export const DEFAULT_EDITOR_TITLE_FONT_SIZE = 23;
export const MIN_EDITOR_TITLE_FONT_SIZE = 16;
export const MAX_EDITOR_TITLE_FONT_SIZE = 34;
export const DEFAULT_EDITOR_CONTENT_FONT_SIZE = 20;
export const MIN_EDITOR_CONTENT_FONT_SIZE = 14;
export const MAX_EDITOR_CONTENT_FONT_SIZE = 29;

const normalizeEditorFontSize = (
  value: unknown,
  fallback: number,
  min: number,
  max: number,
) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }

  return Math.min(max, Math.max(min, Math.round(value)));
};

export const normalizeEditorTitleFontSize = (value: unknown) => normalizeEditorFontSize(
  value,
  DEFAULT_EDITOR_TITLE_FONT_SIZE,
  MIN_EDITOR_TITLE_FONT_SIZE,
  MAX_EDITOR_TITLE_FONT_SIZE,
);

export const normalizeEditorContentFontSize = (value: unknown) => normalizeEditorFontSize(
  value,
  DEFAULT_EDITOR_CONTENT_FONT_SIZE,
  MIN_EDITOR_CONTENT_FONT_SIZE,
  MAX_EDITOR_CONTENT_FONT_SIZE,
);

export type AppSettings = {
  collapsedTodoGroupIds: string[];
  customTags: string[];
  dateLabelDisplayMode: DateLabelDisplayMode;
  deletedTodos: DeletedTodo[];
  editorContentFontSize: number;
  editorTitleFontSize: number;
  filterConfigUiState: FilterConfigUiState;
  filterColors: FilterColorSettings;
  filterMenuShortcuts: FilterMenuShortcut[];
  googleDriveBackupEnabled: boolean;
  googleDriveLastBackupAt: string | null;
  googleDriveLastRestoreAt: string | null;
  habitNotificationsPaused: boolean;
  habitQuietHoursEnabled: boolean;
  habitNotificationText: string;
  history: AppHistoryState;
  hideDoneTodos: boolean;
  lastCreateTodoFilters: TodoFilters;
  listMenuTree: StoredListMenuNode[];
  listOrderMode: ListOrderMode;
  menuPresets: StoredMenuPreset[];
  metaTagVisibility: MetaTagVisibility;
  presetLabelTagsSeeded: boolean;
  quickPresetDefaultsVersion: number;
  quickPresetNavIconNames: QuickPresetNavIconNames;
  quickPresetNavPresetIds: QuickPresetNavPresetIds;
  avoidedFilters: TodoFilters;
  requiredFilters: TodoFilters;
  selectedFilters: TodoFilters;
  showOverdueMetaTags: boolean;
  showPresetPropertiesAboveSearch: boolean;
  todoGroupMode: TodoGroupMode;
  todoSortMode: TodoSortMode;
  widgetNewItemList: string;
};

export const cloneListMenuTree = (nodes: StoredListMenuNode[]): StoredListMenuNode[] =>
  nodes.map((node) => {
    const iconName = normalizeMaterialCommunityIconName(node.iconName);

    return {
      label: node.label,
      ...(iconName ? { iconName } : {}),
      ...(node.showInNavbar === false ? { showInNavbar: false } : {}),
      ...(node.searchKeywords ? { searchKeywords: node.searchKeywords } : {}),
      sortMode: node.sortMode,
      groupMode: node.groupMode,
      subsectionSortMode: node.subsectionSortMode,
      subsectionGroupMode: node.subsectionGroupMode,
      children: node.children ? cloneListMenuTree(node.children) : undefined,
    };
  });

export const cloneMenuPresetSections = (
  sections: StoredMenuPresetSection[] = [],
): StoredMenuPresetSection[] =>
  sections.map((section) => ({
    id: section.id,
    label: section.label,
    ...(section.metaTagVisibility
      ? { metaTagVisibility: cloneMetaTagVisibility(section.metaTagVisibility) }
      : {}),
    filters: cloneTodoFilters(section.filters),
    requiredFilters: pruneTodoFilters(section.requiredFilters, section.filters),
    avoidedFilters: cloneTodoFilters(section.avoidedFilters),
    listOrderMode: section.listOrderMode,
    todoGroupMode: section.todoGroupMode,
    todoSortMode: section.todoSortMode,
    createdAt: section.createdAt,
  }));

export const cloneMenuPresets = (presets: StoredMenuPreset[]): StoredMenuPreset[] =>
  presets.map((preset) => {
    const sections = cloneMenuPresetSections(preset.sections);

    return {
      id: preset.id,
      label: preset.label,
      ...(preset.searchKeywords ? { searchKeywords: preset.searchKeywords } : {}),
      ...(preset.metaTagVisibility
        ? { metaTagVisibility: cloneMetaTagVisibility(preset.metaTagVisibility) }
        : {}),
      filters: cloneTodoFilters(preset.filters),
      requiredFilters: pruneTodoFilters(preset.requiredFilters, preset.filters),
      avoidedFilters: cloneTodoFilters(preset.avoidedFilters),
      listOrderMode: preset.listOrderMode,
      todoGroupMode: preset.todoGroupMode,
      todoSortMode: preset.todoSortMode,
      createdAt: preset.createdAt,
      ...(sections.length > 0 ? { sections } : {}),
    };
  });

export const normalizeCustomTags = (value: unknown): string[] =>
  normalizeTodoTags(value).sort((first, second) => first.localeCompare(second));

export const normalizeQuickPresetNavPresetIds = (value: unknown): QuickPresetNavPresetIds => {
  if (!Array.isArray(value) || value.length === 0) {
    return [];
  }

  const slotCount = Math.min(value.length, QUICK_PRESET_NAV_MAX_SLOT_COUNT);

  return Array.from({ length: slotCount }, (_, index) => {
    const presetId = value[index];
    return typeof presetId === 'string' && presetId.trim() ? presetId.trim() : null;
  });
};

export const cloneQuickPresetNavPresetIds = (
  presetIds: QuickPresetNavPresetIds,
): QuickPresetNavPresetIds => normalizeQuickPresetNavPresetIds(presetIds);

const normalizeQuickPresetNavIconName = (value: unknown, index: number): string => {
  const fallbackIconName = DEFAULT_QUICK_PRESET_NAV_ICON_NAMES[
    index % DEFAULT_QUICK_PRESET_NAV_ICON_NAMES.length
  ] ?? 'star-four-points';

  return resolveMaterialCommunityIconName(value, fallbackIconName);
};

export const normalizeQuickPresetNavIconNames = (
  value: unknown,
  expectedLength?: number,
): QuickPresetNavIconNames => {
  if (!Array.isArray(value) || value.length === 0) {
    return [];
  }

  const slotCount = Math.min(
    expectedLength ?? value.length,
    QUICK_PRESET_NAV_MAX_SLOT_COUNT,
  );

  return Array.from({ length: slotCount }, (_, index) => (
    normalizeQuickPresetNavIconName(value[index], index)
  ));
};

export const cloneQuickPresetNavIconNames = (
  iconNames: QuickPresetNavIconNames,
  expectedLength?: number,
): QuickPresetNavIconNames => normalizeQuickPresetNavIconNames(iconNames, expectedLength);

const normalizeQuickPresetDefaultsVersion = (value: unknown): number => (
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0
);

export const ensureQuickPresetDefaults = (
  menuPresets: StoredMenuPreset[],
  quickPresetNavPresetIds: QuickPresetNavPresetIds,
  quickPresetNavIconNames: QuickPresetNavIconNames,
  quickPresetDefaultsVersion: number,
) => {
  const normalizedVersion = normalizeQuickPresetDefaultsVersion(quickPresetDefaultsVersion);
  if (normalizedVersion >= QUICK_PRESET_DEFAULTS_VERSION) {
    return {
      removedUnintendedRecoveryPresets: false,
      menuPresets: cloneMenuPresets(menuPresets),
      quickPresetDefaultsVersion: normalizedVersion,
      quickPresetNavIconNames: cloneQuickPresetNavIconNames(
        quickPresetNavIconNames,
        quickPresetNavPresetIds.length || undefined,
      ),
      quickPresetNavPresetIds: cloneQuickPresetNavPresetIds(quickPresetNavPresetIds),
    };
  }

  const existingAssignments = cloneQuickPresetNavPresetIds(quickPresetNavPresetIds);
  const removedUnintendedRecoveryPresets =
    normalizedVersion === 3 &&
    hasUnintendedRecoveryPresetConfiguration(menuPresets, existingAssignments);
  const hasLostEmptyPresetConfiguration =
    menuPresets.length === 0 && existingAssignments.length === 0;
  const shouldRestoreSavedPresetConfiguration =
    removedUnintendedRecoveryPresets || hasLostEmptyPresetConfiguration;
  const recoveredMenuPresets = shouldRestoreSavedPresetConfiguration
    ? cloneMenuPresets(RECOVERED_QUICK_MENU_PRESETS)
    : cloneMenuPresets(menuPresets);
  const redundantGroupMigratedMenuPresets = normalizedVersion < 6
    ? migrateRedundantListGroupPresets(recoveredMenuPresets)
    : recoveredMenuPresets;
  const nextMenuPresets = normalizedVersion < 7
    ? migrateLegacyRoutinePreset(redundantGroupMigratedMenuPresets)
    : redundantGroupMigratedMenuPresets;
  const nextAssignments = shouldRestoreSavedPresetConfiguration
    ? cloneQuickPresetNavPresetIds(RECOVERED_QUICK_PRESET_NAV_PRESET_IDS)
    : existingAssignments;
  const existingIconNames = cloneQuickPresetNavIconNames(
    quickPresetNavIconNames,
    nextAssignments.length || undefined,
  );

  return {
    removedUnintendedRecoveryPresets,
    menuPresets: nextMenuPresets,
    quickPresetDefaultsVersion: QUICK_PRESET_DEFAULTS_VERSION,
    quickPresetNavIconNames: shouldRestoreSavedPresetConfiguration
      ? cloneQuickPresetNavIconNames(
          RECOVERED_QUICK_PRESET_NAV_ICON_NAMES,
          nextAssignments.length,
        )
      : existingIconNames,
    quickPresetNavPresetIds: nextAssignments,
  };
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  collapsedTodoGroupIds: [],
  customTags: [],
  dateLabelDisplayMode: 'exact',
  deletedTodos: [],
  editorContentFontSize: DEFAULT_EDITOR_CONTENT_FONT_SIZE,
  editorTitleFontSize: DEFAULT_EDITOR_TITLE_FONT_SIZE,
  filterConfigUiState: DEFAULT_FILTER_CONFIG_UI_STATE,
  filterColors: cloneFilterColors(),
  filterMenuShortcuts: cloneFilterMenuShortcuts(DEFAULT_FILTER_MENU_SHORTCUTS),
  googleDriveBackupEnabled: false,
  googleDriveLastBackupAt: null,
  googleDriveLastRestoreAt: null,
  habitNotificationsPaused: false,
  habitQuietHoursEnabled: true,
  habitNotificationText: 'Routine',
  history: {
    redo: [],
    undo: [],
  },
  hideDoneTodos: false,
  lastCreateTodoFilters: cloneTodoFilters(),
  listMenuTree: ensureListMenuTreeCoversPresetLists(
    cloneListMenuTree(DEFAULT_LIST_MENU_TREE),
    DEFAULT_QUICK_MENU_PRESETS,
    (label) => ({ label }),
  ),
  listOrderMode: 'alphabetical',
  menuPresets: cloneMenuPresets(DEFAULT_QUICK_MENU_PRESETS),
  metaTagVisibility: cloneMetaTagVisibility(),
  presetLabelTagsSeeded: false,
  quickPresetDefaultsVersion: QUICK_PRESET_DEFAULTS_VERSION,
  quickPresetNavIconNames: cloneQuickPresetNavIconNames(DEFAULT_QUICK_PRESET_NAV_ICON_NAMES),
  quickPresetNavPresetIds: cloneQuickPresetNavPresetIds(DEFAULT_QUICK_PRESET_NAV_PRESET_IDS),
  avoidedFilters: cloneTodoFilters(),
  requiredFilters: cloneTodoFilters(),
  selectedFilters: cloneTodoFilters(),
  showOverdueMetaTags: true,
  showPresetPropertiesAboveSearch: false,
  todoGroupMode: 'none',
  todoSortMode: 'newest',
  widgetNewItemList: DEFAULT_WIDGET_NEW_ITEM_LIST,
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const normalizeTodoGroupMode = (value: unknown): TodoGroupMode => {
  if (
    value === 'date' ||
    value === 'list' ||
    value === 'priority' ||
    value === 'status'
  ) {
    return value;
  }

  return 'none';
};

const normalizeCollapsedTodoGroupIds = (value: unknown): string[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
};

const normalizeBooleanRecordValue = (
  record: Record<string, unknown>,
  key: keyof FilterConfigExpandedSections,
) => (
  typeof record[key] === 'boolean'
    ? record[key] as boolean
    : DEFAULT_FILTER_CONFIG_UI_STATE.expandedSections[key]
);

export const normalizeFilterConfigUiState = (value: unknown): FilterConfigUiState => {
  if (!isRecord(value)) {
    return {
      expandedSections: { ...DEFAULT_FILTER_CONFIG_UI_STATE.expandedSections },
      scrollOffsetY: DEFAULT_FILTER_CONFIG_UI_STATE.scrollOffsetY,
    };
  }

  const expandedSections = isRecord(value.expandedSections) ? value.expandedSections : {};
  const scrollOffsetY = (
    typeof value.scrollOffsetY === 'number' &&
    Number.isFinite(value.scrollOffsetY) &&
    value.scrollOffsetY >= 0
  )
    ? value.scrollOffsetY
    : null;

  return {
    expandedSections: {
      lists: normalizeBooleanRecordValue(expandedSections, 'lists'),
      tags: normalizeBooleanRecordValue(expandedSections, 'tags'),
      priority: normalizeBooleanRecordValue(expandedSections, 'priority'),
      date: normalizeBooleanRecordValue(expandedSections, 'date'),
      sort: normalizeBooleanRecordValue(expandedSections, 'sort'),
      group: normalizeBooleanRecordValue(expandedSections, 'group'),
      metaTags: normalizeBooleanRecordValue(expandedSections, 'metaTags'),
    },
    scrollOffsetY,
  };
};

export const cloneFilterConfigUiState = (
  state: FilterConfigUiState = DEFAULT_FILTER_CONFIG_UI_STATE,
): FilterConfigUiState => normalizeFilterConfigUiState(state);

const normalizeTodoSortMode = (value: unknown): TodoSortMode => {
  if (
    value === 'alphabetical' ||
    value === 'date' ||
    value === 'newest' ||
    value === 'oldest' ||
    value === 'priority' ||
    value === 'priorityDate'
  ) {
    return value;
  }

  return 'newest';
};

const normalizeMenuPresetSearchKeywords = (value: unknown): string | undefined => {
  if (typeof value !== 'string') {
    return undefined;
  }

  const keywords = value.replace(/\s+/g, ' ').trim();
  return keywords ? keywords : undefined;
};

const parseOptionalTodoSortMode = (value: unknown): TodoSortMode | undefined => {
  if (
    value === 'alphabetical' ||
    value === 'date' ||
    value === 'newest' ||
    value === 'oldest' ||
    value === 'priority' ||
    value === 'priorityDate'
  ) {
    return value;
  }

  return undefined;
};

const parseOptionalTodoGroupMode = (value: unknown): TodoGroupMode | undefined => {
  if (
    value === 'date' ||
    value === 'list' ||
    value === 'none' ||
    value === 'priority' ||
    value === 'status'
  ) {
    return value;
  }

  return undefined;
};

export const collectListNodeLabels = (nodes: StoredListMenuNode[]): string[] => {
  const labels: string[] = [];
  const seen = new Set<string>();

  const walk = (items: StoredListMenuNode[]) => {
    for (const item of items) {
      const key = item.label.toLocaleLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        labels.push(item.label);
      }

      if (item.children?.length) {
        walk(item.children);
      }
    }
  };

  walk(nodes);
  return labels;
};

export const findListMenuNode = (
  nodes: StoredListMenuNode[],
  label: string,
): StoredListMenuNode | null => {
  const target = label.toLocaleLowerCase();

  for (const node of nodes) {
    if (node.label.toLocaleLowerCase() === target) {
      return node;
    }

    if (node.children?.length) {
      const match = findListMenuNode(node.children, label);
      if (match) {
        return match;
      }
    }
  }

  return null;
};

export type ListSubsectionContext = {
  parentLabel: string;
  subsectionLabels: string[];
};

export const resolveListDisplaySettings = (
  tree: StoredListMenuNode[],
  selectedListFilters: string[],
  globalSortMode: TodoSortMode,
  globalGroupMode: TodoGroupMode,
): ActiveListDisplaySettings => {
  if (selectedListFilters.length !== 1) {
    return {
      listLabel: null,
      isSubsectionView: false,
      sortMode: globalSortMode,
      groupMode: globalGroupMode,
    };
  }

  const listLabel = selectedListFilters[0];
  const node = findListMenuNode(tree, listLabel);
  if (!node) {
    return {
      listLabel,
      isSubsectionView: false,
      sortMode: globalSortMode,
      groupMode: globalGroupMode,
    };
  }

  if (getListSubsectionContext(tree, selectedListFilters)) {
    return {
      listLabel,
      isSubsectionView: true,
      sortMode: node.subsectionSortMode ?? globalSortMode,
      groupMode: node.subsectionGroupMode ?? globalGroupMode,
    };
  }

  return {
    listLabel,
    isSubsectionView: false,
    sortMode: node.sortMode ?? globalSortMode,
    groupMode: node.groupMode ?? globalGroupMode,
  };
};

export const updateListNodeDisplaySettings = (
  nodes: StoredListMenuNode[],
  label: string,
  isSubsectionView: boolean,
  update: {
    sortMode?: TodoSortMode;
    groupMode?: TodoGroupMode;
  },
): StoredListMenuNode[] => {
  const target = label.toLocaleLowerCase();
  let changed = false;

  const nextNodes = nodes.map((node) => {
    if (node.label.toLocaleLowerCase() === target) {
      const currentSortMode = isSubsectionView ? node.subsectionSortMode : node.sortMode;
      const currentGroupMode = isSubsectionView ? node.subsectionGroupMode : node.groupMode;
      const sortModeChanged = (
        update.sortMode !== undefined && update.sortMode !== currentSortMode
      );
      const groupModeChanged = (
        update.groupMode !== undefined && update.groupMode !== currentGroupMode
      );

      if (!sortModeChanged && !groupModeChanged) {
        return node;
      }

      changed = true;

      if (isSubsectionView) {
        return {
          ...node,
          ...(update.sortMode !== undefined ? { subsectionSortMode: update.sortMode } : {}),
          ...(update.groupMode !== undefined ? { subsectionGroupMode: update.groupMode } : {}),
        };
      }

      return {
        ...node,
        ...(update.sortMode !== undefined ? { sortMode: update.sortMode } : {}),
        ...(update.groupMode !== undefined ? { groupMode: update.groupMode } : {}),
      };
    }

    if (!node.children?.length) {
      return node;
    }

    const children = updateListNodeDisplaySettings(node.children, label, isSubsectionView, update);
    if (children === node.children) {
      return node;
    }

    changed = true;
    return { ...node, children };
  });

  return changed ? nextNodes : nodes;
};

export const clearListNodeDisplaySettings = (
  nodes: StoredListMenuNode[],
  label: string,
  isSubsectionView: boolean,
  field: 'sort' | 'group' | 'both',
): StoredListMenuNode[] => {
  const target = label.toLocaleLowerCase();

  return nodes.map((node) => {
    if (node.label.toLocaleLowerCase() === target) {
      if (isSubsectionView) {
        const next = { ...node };
        if (field === 'sort' || field === 'both') {
          delete next.subsectionSortMode;
        }
        if (field === 'group' || field === 'both') {
          delete next.subsectionGroupMode;
        }
        return next;
      }

      const next = { ...node };
      if (field === 'sort' || field === 'both') {
        delete next.sortMode;
      }
      if (field === 'group' || field === 'both') {
        delete next.groupMode;
      }
      return next;
    }

    if (!node.children?.length) {
      return node;
    }

    const children = clearListNodeDisplaySettings(node.children, label, isSubsectionView, field);
    return children === node.children ? node : { ...node, children };
  });
};

export const getListSubsectionContext = (
  tree: StoredListMenuNode[],
  selectedListFilters: string[],
): ListSubsectionContext | null => {
  if (selectedListFilters.length !== 1) {
    return null;
  }

  const node = findListMenuNode(tree, selectedListFilters[0]);
  if (!node?.children?.length) {
    return null;
  }

  return {
    parentLabel: node.label,
    subsectionLabels: node.children.map((child) => child.label),
  };
};

export const todoMatchesSelectedListFilters = (
  listFilters: string[],
  todoListFilters: string[],
  tree: StoredListMenuNode[],
) => {
  if (listFilters.length === 0) {
    return true;
  }

  const normalizedTodoListFilters = new Set(
    todoListFilters.map((label) => label.trim().toLocaleLowerCase()),
  );

  return listFilters.some((selectedLabel) => {
    const normalizedSelectedLabel = selectedLabel.trim().toLocaleLowerCase();
    if (normalizedTodoListFilters.has(normalizedSelectedLabel)) {
      return true;
    }

    const node = findListMenuNode(tree, selectedLabel);
    if (!node?.children?.length) {
      return false;
    }

    const childLabels = new Set(
      node.children.map((child) => child.label.trim().toLocaleLowerCase()),
    );
    return [...normalizedTodoListFilters].some((label) => childLabels.has(label));
  });
};

const normalizeListMenuTreeNodes = (
  value: unknown,
): StoredListMenuNode[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((item): StoredListMenuNode | null => {
      if (!isRecord(item) || typeof item.label !== 'string') {
        return null;
      }

      const label = formatListLabel(item.label);
      if (!label) {
        return null;
      }

      const children = normalizeListMenuTreeNodes(item.children);

      const sortMode = parseOptionalTodoSortMode(item.sortMode);
      const groupMode = parseOptionalTodoGroupMode(item.groupMode);
      const subsectionSortMode = parseOptionalTodoSortMode(item.subsectionSortMode);
      const subsectionGroupMode = parseOptionalTodoGroupMode(item.subsectionGroupMode);
      const iconName = normalizeMaterialCommunityIconName(item.iconName);
      const showInNavbar = item.showInNavbar === false ? false : undefined;
      const searchKeywords = normalizeMenuPresetSearchKeywords(item.searchKeywords);

      return {
        label,
        ...(iconName ? { iconName } : {}),
        ...(showInNavbar === false ? { showInNavbar: false } : {}),
        ...(searchKeywords ? { searchKeywords } : {}),
        ...(sortMode !== undefined ? { sortMode } : {}),
        ...(groupMode !== undefined ? { groupMode } : {}),
        ...(subsectionSortMode !== undefined ? { subsectionSortMode } : {}),
        ...(subsectionGroupMode !== undefined ? { subsectionGroupMode } : {}),
        children: children.length > 0 ? children : undefined,
      };
    })
    .filter((item): item is StoredListMenuNode => Boolean(item));
};

export const normalizeListMenuTree = (
  value: unknown,
  fallback: StoredListMenuNode[] = DEFAULT_LIST_MENU_TREE,
): StoredListMenuNode[] => {
  const nodes = normalizeListMenuTreeNodes(value);
  return nodes.length > 0 ? nodes : cloneListMenuTree(fallback);
};

export const normalizeMenuPresets = (value: unknown): StoredMenuPreset[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  const normalizeMenuPresetSections = (sectionsValue: unknown): StoredMenuPresetSection[] => {
    if (!Array.isArray(sectionsValue)) {
      return [];
    }

    return sectionsValue
      .map((section, sectionIndex): StoredMenuPresetSection | null => {
        if (!isRecord(section)) {
          return null;
        }

        const id = typeof section.id === 'string' && section.id.trim()
          ? section.id.trim()
          : `section-${sectionIndex + 1}`;
        const label = typeof section.label === 'string' && section.label.trim()
          ? section.label.trim()
          : `Section ${sectionIndex + 1}`;
        const createdAt =
          typeof section.createdAt === 'number' && Number.isFinite(section.createdAt)
            ? section.createdAt
            : 0;
        const filters = normalizeTodoFilters(section.filters);

        return {
          id,
          label,
          metaTagVisibility: normalizeMetaTagVisibility(section.metaTagVisibility),
          filters,
          requiredFilters: pruneTodoFilters(normalizeTodoFilters(section.requiredFilters), filters),
          avoidedFilters: normalizeTodoFilters(section.avoidedFilters),
          listOrderMode: section.listOrderMode === 'manual' ? 'manual' : 'alphabetical',
          todoGroupMode: normalizeTodoGroupMode(section.todoGroupMode),
          todoSortMode: normalizeTodoSortMode(section.todoSortMode),
          createdAt,
        };
      })
      .filter((section): section is StoredMenuPresetSection => Boolean(section));
  };

  return value
    .map((item, index): StoredMenuPreset | null => {
      if (!isRecord(item)) {
        return null;
      }

      const id = typeof item.id === 'string' && item.id.trim()
        ? item.id.trim()
        : `preset-${index + 1}`;
      const label = typeof item.label === 'string' && item.label.trim()
        ? item.label.trim()
        : `List ${index + 1}`;
      const createdAt = typeof item.createdAt === 'number' && Number.isFinite(item.createdAt)
        ? item.createdAt
        : 0;
      const searchKeywords = normalizeMenuPresetSearchKeywords(item.searchKeywords);
      const filters = normalizeTodoFilters(item.filters);
      const sections = normalizeMenuPresetSections(item.sections);

      return {
        id,
        label,
        ...(searchKeywords ? { searchKeywords } : {}),
        metaTagVisibility: normalizeMetaTagVisibility(item.metaTagVisibility),
        filters,
        requiredFilters: pruneTodoFilters(normalizeTodoFilters(item.requiredFilters), filters),
        avoidedFilters: normalizeTodoFilters(item.avoidedFilters),
        listOrderMode: item.listOrderMode === 'manual' ? 'manual' : 'alphabetical',
        todoGroupMode: normalizeTodoGroupMode(item.todoGroupMode),
        todoSortMode: normalizeTodoSortMode(item.todoSortMode),
        createdAt,
        ...(sections.length > 0 ? { sections } : {}),
      };
    })
    .filter((item): item is StoredMenuPreset => Boolean(item));
};

const normalizeAppHistoryEntryLabel = (value: unknown): string => {
  if (typeof value !== 'string') {
    return 'Change';
  }

  const label = value.replace(/\s+/g, ' ').trim();
  return label || 'Change';
};

const normalizeAppHistorySnapshotRecord = (
  value: Record<string, unknown>,
): AppHistorySnapshot => {
  const selectedFilters = normalizeTodoFilters(value.selectedFilters);
  const quickPresetNavPresetIds = normalizeQuickPresetNavPresetIds(
    value.quickPresetNavPresetIds,
  );
  const menuPresets = normalizeMenuPresets(value.menuPresets);
  const listMenuTree = ensureListMenuTreeCoversPresetLists(
    normalizeListMenuTree(value.listMenuTree),
    menuPresets,
    (label) => ({ label }),
  );

  return {
    customTags: normalizeCustomTags(value.customTags),
    dateLabelDisplayMode: normalizeDateLabelDisplayMode(value.dateLabelDisplayMode),
    deletedTodos: normalizeDeletedTodos(value.deletedTodos),
    filterMenuShortcuts: normalizeFilterMenuShortcuts(value.filterMenuShortcuts),
    filterColors: normalizeFilterColors(value.filterColors),
    googleDriveBackupEnabled: value.googleDriveBackupEnabled === true,
    habitNotificationsPaused: value.habitNotificationsPaused === true,
    habitQuietHoursEnabled: value.habitQuietHoursEnabled !== false,
    habitNotificationText: normalizeRoutineNotificationText(value.habitNotificationText),
    hideDoneTodos: value.hideDoneTodos === true,
    lastCreateTodoFilters: normalizeTodoFilters(value.lastCreateTodoFilters),
    listMenuTree,
    listOrderMode: value.listOrderMode === 'manual' ? 'manual' : 'alphabetical',
    menuPresets,
    metaTagVisibility: normalizeMetaTagVisibility(value.metaTagVisibility),
    presetLabelTagsSeeded: value.presetLabelTagsSeeded === true,
    quickPresetNavIconNames: normalizeQuickPresetNavIconNames(
      value.quickPresetNavIconNames,
      quickPresetNavPresetIds.length || undefined,
    ),
    quickPresetNavPresetIds,
    avoidedFilters: normalizeTodoFilters(value.avoidedFilters),
    requiredFilters: pruneTodoFilters(
      normalizeTodoFilters(value.requiredFilters),
      selectedFilters,
    ),
    selectedFilters,
    showOverdueMetaTags: value.showOverdueMetaTags !== false,
    todoGroupMode: normalizeTodoGroupMode(value.todoGroupMode),
    todoSortMode: normalizeTodoSortMode(value.todoSortMode),
    todos: Array.isArray(value.todos)
      ? value.todos
        .map(normalizeTodo)
        .filter((todo): todo is Todo => Boolean(todo))
        .map(cloneTodo)
      : [],
  };
};

const savedHistorySnapshots = new WeakMap<object, AppHistorySnapshot>();

export const normalizeAppHistorySnapshot = (
  value: unknown,
): AppHistorySnapshot | null => {
  if (!isRecord(value) || !Array.isArray(value.todos)) {
    return null;
  }

  const snapshot = normalizeAppHistorySnapshotRecord(value);
  savedHistorySnapshots.set(snapshot, snapshot);
  return snapshot;
};

const normalizeAppHistoryEntries = (
  value: unknown,
  prepareSnapshot: typeof normalizeAppHistorySnapshot,
): AppHistoryEntry[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  const usedIds = new Set<number>();

  return value
    .map((item, index): AppHistoryEntry | null => {
      if (!isRecord(item)) {
        return null;
      }

      const snapshot = prepareSnapshot(item.snapshot);
      if (!snapshot) {
        return null;
      }

      const rawId = typeof item.id === 'number' && Number.isFinite(item.id) && item.id > 0
        ? Math.floor(item.id)
        : index + 1;
      let id = rawId;
      while (usedIds.has(id)) {
        id += 1;
      }
      usedIds.add(id);

      return {
        id,
        label: normalizeAppHistoryEntryLabel(item.label),
        snapshot,
      };
    })
    .filter((item): item is AppHistoryEntry => Boolean(item))
    .slice(0, APP_HISTORY_LIMIT);
};

const normalizeHistory = (
  value: unknown,
  prepareSnapshot: typeof normalizeAppHistorySnapshot,
): AppHistoryState => {
  if (!isRecord(value)) {
    return {
      redo: [],
      undo: [],
    };
  }

  return {
    redo: normalizeAppHistoryEntries(value.redo, prepareSnapshot),
    undo: normalizeAppHistoryEntries(value.undo, prepareSnapshot),
  };
};

export const normalizeAppHistoryState = (value: unknown): AppHistoryState => (
  normalizeHistory(value, normalizeAppHistorySnapshot)
);

export const cloneAppHistoryState = (
  history: AppHistoryState,
): AppHistoryState => normalizeAppHistoryState(history);

const normalizeSettings = (value: unknown, preparedHistory?: AppHistoryState): AppSettings => {
  if (!isRecord(value)) {
    return {
      ...DEFAULT_APP_SETTINGS,
      customTags: [],
      deletedTodos: [],
      filterConfigUiState: cloneFilterConfigUiState(),
      filterColors: cloneFilterColors(),
      filterMenuShortcuts: cloneFilterMenuShortcuts(DEFAULT_FILTER_MENU_SHORTCUTS),
      history: {
        redo: [],
        undo: [],
      },
      hideDoneTodos: false,
      listMenuTree: cloneListMenuTree(DEFAULT_APP_SETTINGS.listMenuTree),
      menuPresets: cloneMenuPresets(DEFAULT_APP_SETTINGS.menuPresets),
      presetLabelTagsSeeded: false,
      quickPresetNavIconNames: cloneQuickPresetNavIconNames(
        DEFAULT_APP_SETTINGS.quickPresetNavIconNames,
      ),
      quickPresetNavPresetIds: cloneQuickPresetNavPresetIds(
        DEFAULT_APP_SETTINGS.quickPresetNavPresetIds,
      ),
      avoidedFilters: cloneTodoFilters(),
      requiredFilters: cloneTodoFilters(),
      selectedFilters: cloneTodoFilters(),
      showOverdueMetaTags: true,
      showPresetPropertiesAboveSearch: false,
      todoGroupMode: 'none',
      todoSortMode: 'newest',
    };
  }

  const normalizedQuickPresetNavPresetIds = normalizeQuickPresetNavPresetIds(
    value.quickPresetNavPresetIds,
  );
  const quickPresetDefaults = ensureQuickPresetDefaults(
    normalizeMenuPresets(value.menuPresets),
    normalizedQuickPresetNavPresetIds,
    normalizeQuickPresetNavIconNames(
      value.quickPresetNavIconNames,
      normalizedQuickPresetNavPresetIds.length || undefined,
    ),
    normalizeQuickPresetDefaultsVersion(value.quickPresetDefaultsVersion),
  );
  const normalizedHistory = preparedHistory ?? normalizeAppHistoryState(value.history);
  const history = quickPresetDefaults.removedUnintendedRecoveryPresets
    ? {
        redo: normalizedHistory.redo.filter((entry) => (
          !hasUnintendedRecoveryPresetConfiguration(
            entry.snapshot.menuPresets,
            entry.snapshot.quickPresetNavPresetIds,
          )
        )),
        undo: normalizedHistory.undo.filter((entry) => (
          !hasUnintendedRecoveryPresetConfiguration(
            entry.snapshot.menuPresets,
            entry.snapshot.quickPresetNavPresetIds,
          )
        )),
      }
    : normalizedHistory;
  const selectedFilters = normalizeTodoFilters(value.selectedFilters);
  const widgetNewItemList =
    typeof value.widgetNewItemList === 'string' && formatListLabel(value.widgetNewItemList)
      ? formatListLabel(value.widgetNewItemList)
      : DEFAULT_WIDGET_NEW_ITEM_LIST;
  const normalizedListMenuTree = normalizeListMenuTree(value.listMenuTree);
  const presetBackedListMenuTree = ensureListMenuTreeCoversPresetLists(
    normalizedListMenuTree,
    quickPresetDefaults.menuPresets,
    (label) => ({ label }),
  );
  const hasWidgetDestinationList = collectListNodeLabels(presetBackedListMenuTree).some(
    (label) => label.toLocaleLowerCase() === widgetNewItemList.toLocaleLowerCase(),
  );
  const listMenuTree = hasWidgetDestinationList
    ? presetBackedListMenuTree
    : [{ label: widgetNewItemList }, ...presetBackedListMenuTree];

  return {
    collapsedTodoGroupIds: normalizeCollapsedTodoGroupIds(value.collapsedTodoGroupIds),
    customTags: normalizeCustomTags(value.customTags),
    dateLabelDisplayMode: normalizeDateLabelDisplayMode(value.dateLabelDisplayMode),
    deletedTodos: normalizeDeletedTodos(value.deletedTodos),
    editorContentFontSize: normalizeEditorContentFontSize(value.editorContentFontSize),
    editorTitleFontSize: normalizeEditorTitleFontSize(value.editorTitleFontSize),
    filterConfigUiState: normalizeFilterConfigUiState(value.filterConfigUiState),
    filterColors: normalizeFilterColors(value.filterColors),
    filterMenuShortcuts: normalizeFilterMenuShortcuts(value.filterMenuShortcuts),
    googleDriveBackupEnabled: value.googleDriveBackupEnabled === true,
    googleDriveLastBackupAt:
      typeof value.googleDriveLastBackupAt === 'string' ? value.googleDriveLastBackupAt : null,
    googleDriveLastRestoreAt:
      typeof value.googleDriveLastRestoreAt === 'string' ? value.googleDriveLastRestoreAt : null,
    habitNotificationsPaused: value.habitNotificationsPaused === true,
    habitQuietHoursEnabled: value.habitQuietHoursEnabled !== false,
    habitNotificationText: normalizeRoutineNotificationText(value.habitNotificationText),
    history,
    hideDoneTodos: value.hideDoneTodos === true,
    lastCreateTodoFilters: normalizeTodoFilters(value.lastCreateTodoFilters),
    listMenuTree,
    listOrderMode: value.listOrderMode === 'manual' ? 'manual' : 'alphabetical',
    menuPresets: quickPresetDefaults.menuPresets,
    metaTagVisibility: normalizeMetaTagVisibility(value.metaTagVisibility),
    presetLabelTagsSeeded: value.presetLabelTagsSeeded === true,
    quickPresetDefaultsVersion: quickPresetDefaults.quickPresetDefaultsVersion,
    quickPresetNavIconNames: quickPresetDefaults.quickPresetNavIconNames,
    quickPresetNavPresetIds: quickPresetDefaults.quickPresetNavPresetIds,
    avoidedFilters: normalizeTodoFilters(value.avoidedFilters),
    requiredFilters: pruneTodoFilters(normalizeTodoFilters(value.requiredFilters), selectedFilters),
    selectedFilters,
    showOverdueMetaTags: value.showOverdueMetaTags !== false,
    showPresetPropertiesAboveSearch: value.showPresetPropertiesAboveSearch === true,
    todoGroupMode: normalizeTodoGroupMode(value.todoGroupMode),
    todoSortMode: normalizeTodoSortMode(value.todoSortMode),
    widgetNewItemList,
  };
};

export const normalizeAppSettings = (value: unknown): AppSettings => normalizeSettings(value);

// View preferences can change repeatedly without changing the undo history.
// Normalize and serialize each immutable history snapshot only once on save.
const historyForSave = new WeakMap<AppHistoryState, { normalized: AppHistoryState; json: string }>();

const prepareHistorySnapshotForSave: typeof normalizeAppHistorySnapshot = (value) => {
  if (!isRecord(value)) return null;
  const cached = savedHistorySnapshots.get(value);
  if (cached) return cached;

  const snapshot = normalizeAppHistorySnapshot(value);
  if (snapshot) savedHistorySnapshots.set(value, snapshot);
  return snapshot;
};

export const appSettingsStore = {
  async load() {
    const stored = await AsyncStorage.getItem(STORAGE_KEY);
    if (!stored) {
      return DEFAULT_APP_SETTINGS;
    }

    const parsed = JSON.parse(stored) as unknown;
    const normalized = normalizeAppSettings(parsed);
    const storedDefaultsVersion = isRecord(parsed)
      ? normalizeQuickPresetDefaultsVersion(parsed.quickPresetDefaultsVersion)
      : 0;

    if (storedDefaultsVersion < normalized.quickPresetDefaultsVersion) {
      await AsyncStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          ...normalized,
          deletedTodos: cloneDeletedTodos(normalized.deletedTodos),
        }),
      );
    }

    return normalized;
  },

  async save(settings: AppSettings) {
    let prepared = historyForSave.get(settings.history);
    if (!prepared) {
      const normalized = normalizeHistory(settings.history, prepareHistorySnapshotForSave);
      prepared = { normalized, json: JSON.stringify(normalized) };
      historyForSave.set(settings.history, prepared);
    }
    const { history, ...normalized } = normalizeSettings(settings, prepared.normalized);
    const historyJson = history === prepared.normalized ? prepared.json : JSON.stringify(history);
    const settingsJson = JSON.stringify({
      ...normalized,
      deletedTodos: cloneDeletedTodos(normalized.deletedTodos),
    });
    await AsyncStorage.setItem(
      STORAGE_KEY,
      `${settingsJson.slice(0, -1)},"history":${historyJson}}`,
    );
  },
};
