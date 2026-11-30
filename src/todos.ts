import {
  freezeDateFilterValue,
  formatDateFilterValue,
  type DateLabelAnchor,
} from './dates';
import { normalizeReminderFilterValues } from './reminders';
import { normalizeRoutineLogs, type RoutineLog } from './routineLogs';

export type TodoFilters = {
  date: string[];
  list: string[];
  priority: string[];
  reminder: string[];
  tag: string[];
};

export type Todo = {
  routineLogs?: RoutineLog[];
  id: string;
  content: string;
  text: string;
  tags: string[];
  pinned: boolean;
  done: boolean;
  createdAt: number;
  updatedAt: number;
  filters: TodoFilters;
};

export type DeletedTodo = Todo & {
  deletedAt: number;
};

export const EMPTY_TODO_FILTERS: TodoFilters = {
  date: [],
  list: [],
  priority: [],
  reminder: [],
  tag: [],
};

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

export const cloneTodoFilters = (filters: TodoFilters = EMPTY_TODO_FILTERS): TodoFilters => ({
  date: [...(filters.date ?? [])],
  list: [...(filters.list ?? [])],
  priority: [...(filters.priority ?? [])],
  reminder: [...(filters.reminder ?? [])],
  tag: [...(filters.tag ?? [])],
});

const normalizeDateFilterValues = (
  values: string[],
  dateAnchor?: DateLabelAnchor,
) => (
  values
    .map((label) => (
      dateAnchor === undefined
        ? formatDateFilterValue(label)
        : freezeDateFilterValue(label, dateAnchor)
    ))
    .filter(Boolean)
);

export const normalizeTodoFilters = (
  value: unknown,
  dateAnchor?: DateLabelAnchor,
): TodoFilters => {
  if (typeof value !== 'object' || value === null) {
    return cloneTodoFilters();
  }

  const filters = value as Partial<TodoFilters>;
  return {
    date: isStringArray(filters.date)
      ? normalizeDateFilterValues(filters.date, dateAnchor)
      : [],
    list: isStringArray(filters.list)
      ? filters.list.map(formatListLabel).filter(Boolean)
      : [],
    priority: isStringArray(filters.priority) ? [...filters.priority] : [],
    reminder: isStringArray(filters.reminder)
      ? normalizeReminderFilterValues(filters.reminder)
      : [],
    tag: isStringArray(filters.tag) ? normalizeTodoTags(filters.tag) : [],
  };
};

const keepSelectedFilterValues = (values: string[], selectedValues: string[]) => {
  const selectedSet = new Set(selectedValues);
  return values.filter((value) => selectedSet.has(value));
};

export const pruneTodoFilters = (
  filters: TodoFilters,
  selectedFilters: TodoFilters,
): TodoFilters => {
  const normalizedFilters = normalizeTodoFilters(filters);
  const normalizedSelectedFilters = normalizeTodoFilters(selectedFilters);

  return {
    date: keepSelectedFilterValues(normalizedFilters.date, normalizedSelectedFilters.date),
    list: keepSelectedFilterValues(normalizedFilters.list, normalizedSelectedFilters.list),
    priority: keepSelectedFilterValues(normalizedFilters.priority, normalizedSelectedFilters.priority),
    reminder: keepSelectedFilterValues(normalizedFilters.reminder, normalizedSelectedFilters.reminder),
    tag: keepSelectedFilterValues(normalizedFilters.tag, normalizedSelectedFilters.tag),
  };
};

export const normalizeTodoText = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .trim();

export const TODO_CONTENT_CHECKBOX_UNCHECKED = '☐';
export const TODO_CONTENT_CHECKBOX_CHECKED = '☑';

export const formatTodoContentCheckboxShortcuts = (value: string) =>
  value.replace(
    /(^|\n)([\t ]*)-[\t ]*([^\s\n][^\n]*)/g,
    (_match, lineStart: string, indentation: string, content: string) => (
      `${lineStart}${indentation}${TODO_CONTENT_CHECKBOX_UNCHECKED} ${content}`
    ),
  );

export const resetTodoContentCheckboxes = (value: string) =>
  value.replace(
    /(^|\n)([\t ]*)☑(?=[\t ]|$)/g,
    (_match, lineStart: string, indentation: string) => (
      `${lineStart}${indentation}${TODO_CONTENT_CHECKBOX_UNCHECKED}`
    ),
  );

export const normalizeTodoContent = (value: string) =>
  formatTodoContentCheckboxShortcuts(value.replace(/\r\n?/g, '\n')).trim();

export const formatTagLabel = (value: string) => {
  const trimmed = value.trim();

  if (!trimmed) {
    return '';
  }

  return trimmed.replace(/\s+/g, ' ');
};

export const normalizeTodoTags = (value: unknown): string[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  const seenTags = new Set<string>();
  const tags: string[] = [];

  value.forEach((item) => {
    if (typeof item !== 'string') {
      return;
    }

    const label = formatTagLabel(item);
    const key = label.toLocaleLowerCase();
    if (!label || seenTags.has(key)) {
      return;
    }

    seenTags.add(key);
    tags.push(label);
  });

  return tags;
};

export const formatListLabel = (value: string) => {
  const trimmed = value.trim();

  if (!trimmed) {
    return '';
  }

  return trimmed
    .split(/\s+/)
    .map((word) => (
      word ? word.charAt(0).toLocaleUpperCase() + word.slice(1) : word
    ))
    .join(' ');
};

export const makeTodo = (
  text: string,
  filters: TodoFilters = EMPTY_TODO_FILTERS,
  content = '',
  createdAt = Date.now(),
  pinned = false,
  tags: string[] = [],
): Todo => ({
  id: `${createdAt}-${Math.random().toString(36).slice(2)}`,
  content: normalizeTodoContent(content),
  text,
  tags: normalizeTodoTags(tags),
  pinned,
  done: false,
  createdAt,
  updatedAt: createdAt,
  filters: normalizeTodoFilters(filters, createdAt),
});

export const isTodo = (value: unknown): value is Todo => {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const todo = value as Partial<Todo>;
  return (
    typeof todo.id === 'string' &&
    (typeof todo.content === 'undefined' || typeof todo.content === 'string') &&
    typeof todo.text === 'string' &&
    (typeof todo.tags === 'undefined' || isStringArray(todo.tags)) &&
    (typeof todo.pinned === 'undefined' || typeof todo.pinned === 'boolean') &&
    typeof todo.done === 'boolean' &&
    typeof todo.createdAt === 'number' &&
    typeof todo.updatedAt === 'number' &&
    typeof todo.filters === 'object' &&
    todo.filters !== null
  );
};

export const normalizeTodo = (value: unknown): Todo | null => {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const todo = value as Partial<Todo>;
  if (
    typeof todo.id !== 'string' ||
    typeof todo.text !== 'string' ||
    typeof todo.done !== 'boolean' ||
    typeof todo.createdAt !== 'number'
  ) {
    return null;
  }

  const updatedAt = typeof todo.updatedAt === 'number' && Number.isFinite(todo.updatedAt)
    ? Math.max(todo.createdAt, todo.updatedAt)
    : todo.createdAt;

  return {
    routineLogs: normalizeRoutineLogs(todo.routineLogs),
    id: todo.id,
    content: typeof todo.content === 'string' ? normalizeTodoContent(todo.content) : '',
    text: todo.text,
    tags: normalizeTodoTags(todo.tags),
    pinned: todo.pinned === true,
    done: todo.done,
    createdAt: todo.createdAt,
    updatedAt,
    filters: normalizeTodoFilters(todo.filters, todo.createdAt),
  };
};

export const touchTodo = <T extends Todo>(todo: T, updatedAt = Date.now()): T => ({
  ...todo,
  updatedAt: Math.max(updatedAt, todo.updatedAt + 1),
});

export const cloneTodo = (todo: Todo): Todo => ({
  ...todo,
  routineLogs: normalizeRoutineLogs(todo.routineLogs),
  tags: normalizeTodoTags(todo.tags),
  filters: cloneTodoFilters(todo.filters),
});

export const cloneDeletedTodos = (todos: DeletedTodo[]): DeletedTodo[] =>
  todos.map((todo) => ({
    ...cloneTodo(todo),
    deletedAt: todo.deletedAt,
  }));

export const normalizeDeletedTodo = (value: unknown): DeletedTodo | null => {
  const todo = normalizeTodo(value);
  if (!todo || typeof value !== 'object' || value === null) {
    return null;
  }

  const deletedAt = (value as Partial<DeletedTodo>).deletedAt;

  return {
    ...todo,
    deletedAt: typeof deletedAt === 'number' && Number.isFinite(deletedAt)
      ? deletedAt
      : 0,
  };
};

export const normalizeDeletedTodos = (value: unknown): DeletedTodo[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  const seenIds = new Set<string>();

  return value
    .map(normalizeDeletedTodo)
    .filter((todo): todo is DeletedTodo => Boolean(todo))
    .filter((todo) => {
      if (seenIds.has(todo.id)) {
        return false;
      }

      seenIds.add(todo.id);
      return true;
    })
    .sort((first, second) =>
      second.deletedAt - first.deletedAt || second.createdAt - first.createdAt
    );
};
