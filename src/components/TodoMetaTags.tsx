import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import {
  type DateLabelAnchor,
  formatDateDisplayLabelParts,
  formatDateFilterValue,
  formatOverdueDaysLabel,
  isDateFilterDueToday,
  isDateFilterOverdue,
  parseISODateLabel,
  type DateLabelDisplayMode,
} from '../dates';
import {
  getFilterColorTheme,
  type FilterColorKey,
  type FilterColorSettings,
} from '../filterColors';
import {
  formatCreatedAtMetaLabel,
  getCreatedAtMetaLookupValue,
  type MetaTagVisibility,
} from '../metaTags';
import {
  decodeTodoReminder,
  formatHabitIntervalLabel,
  formatHabitIntervalShortLabel,
  formatReminderClockLabel,
  formatRepeatLabel,
} from '../reminders';
import {
  APP_FONT_FAMILY,
  FONT_MEDIUM,
  FONT_SEMIBOLD,
  RADIUS_XS,
  THEME_ACCENT,
  THEME_DANGER,
  THEME_DANGER_SOFT,
  THEME_SUCCESS,
  THEME_SUCCESS_SOFT,
} from '../theme';
import { formatListLabel } from '../todos';

const REMINDER_STATUS_COLOR = THEME_ACCENT;
const REPEAT_STATUS_COLOR = THEME_SUCCESS;
const PIN_STATUS_COLOR = THEME_ACCENT;
const DATE_TAG_COLORS = {
  due: {
    background: THEME_SUCCESS_SOFT,
    border: 'transparent',
    text: '#16794B',
  },
  overdue: {
    background: THEME_DANGER_SOFT,
    border: 'transparent',
    text: THEME_DANGER,
  },
} as const;

type MetaTagDescriptor = {
  dateTone?: keyof typeof DATE_TAG_COLORS;
  displayLabel: string;
  filterKey?: FilterColorKey;
  lookupValue: string;
  secondaryLabel?: string;
};

type StatusIconDescriptor = {
  accessibilityLabel: string;
  color: string;
  iconName: React.ComponentProps<typeof Ionicons>['name'];
  id: 'reminder' | 'repeat' | 'pin';
  label?: string;
};

type TodoMetaTagsProps = {
  createdAt?: number;
  dateLabelAnchor?: DateLabelAnchor;
  dateLabel?: string;
  dateLabelDisplayMode?: DateLabelDisplayMode;
  dateStatusKey: string;
  done?: boolean;
  filterColors: FilterColorSettings;
  listLabel?: string;
  pinned?: boolean;
  priorityLabel?: string;
  reminderValues?: string[];
  showOverdueMetaTags?: boolean;
  showReminderTimeLabel?: boolean;
  tagLabels?: string[];
  visibility: MetaTagVisibility;
  wrap?: boolean;
};

const isOverdueStatusLabel = (label: string) => /overdue/i.test(label);

let cachedDateStatusKey = '';
let cachedDateStatusDate = new Date();

const getDateForStatusKey = (dateStatusKey: string): Date => {
  if (dateStatusKey && dateStatusKey === cachedDateStatusKey) {
    return cachedDateStatusDate;
  }

  const parsed = dateStatusKey ? parseISODateLabel(dateStatusKey) : null;
  if (parsed) {
    cachedDateStatusKey = dateStatusKey;
    cachedDateStatusDate = parsed;
    return parsed;
  }

  return new Date();
};

function MetaTag({
  descriptor,
  done,
  filterColors,
}: {
  descriptor: MetaTagDescriptor;
  done?: boolean;
  filterColors: FilterColorSettings;
}) {
  const isPriorityTag = descriptor.filterKey === 'priority';
  const isDateTag = descriptor.filterKey === 'date';
  const colorMetaTag = descriptor.filterKey === 'date' || isPriorityTag;
  const colorTheme = colorMetaTag
    ? getFilterColorTheme(
      filterColors,
      descriptor.filterKey ?? 'date',
      descriptor.lookupValue,
    )
    : null;
  const priorityBackgroundTheme = isPriorityTag
    ? getFilterColorTheme(filterColors, 'priorityBackground', descriptor.lookupValue)
    : null;
  const priorityBorderTheme = isPriorityTag
    ? getFilterColorTheme(filterColors, 'priorityBorder', descriptor.lookupValue)
    : null;
  const dateToneColors = descriptor.dateTone
    ? DATE_TAG_COLORS[descriptor.dateTone]
    : null;
  const backgroundColor = dateToneColors
    ? dateToneColors.background
    : isPriorityTag
      ? priorityBackgroundTheme?.tint ?? '#F1F5FA'
      : colorTheme?.tint ?? '#F1F5FA';
  const textColor = dateToneColors ? dateToneColors.text : colorTheme?.text ?? '#526075';

  const customPriorityBorderColor = isPriorityTag && priorityBorderTheme && !priorityBorderTheme.isNoColor
    ? priorityBorderTheme.border
    : null;

  return (
    <View
      style={[
        styles.tag,
        isDateTag && styles.dateTag,
        {
          backgroundColor,
        },
        customPriorityBorderColor
          ? { borderColor: customPriorityBorderColor, borderWidth: StyleSheet.hairlineWidth }
          : null,
        done && styles.tagDone,
      ]}
    >
      <Text
        numberOfLines={1}
        style={[
          styles.tagText,
          isDateTag && styles.dateTagText,
          { color: textColor },
          done && styles.tagTextDone,
        ]}
      >
        {descriptor.displayLabel}
        {descriptor.secondaryLabel ? (
          <Text
            style={[
              styles.tagSecondaryText,
              isDateTag && styles.dateTagSecondaryText,
              { color: textColor },
              done && styles.tagTextDone,
            ]}
          >
            {` ${descriptor.secondaryLabel}`}
          </Text>
        ) : null}
      </Text>
    </View>
  );
}

function StatusIcon({
  descriptor,
  done,
}: {
  descriptor: StatusIconDescriptor;
  done?: boolean;
}) {
  return (
    <View
      accessibilityLabel={descriptor.accessibilityLabel}
      accessible
      style={[
        styles.statusIcon,
        descriptor.label && styles.statusIconWithLabel,
        done && styles.statusIconDone,
      ]}
    >
      <Ionicons
        color={descriptor.color}
        name={descriptor.iconName}
        size={12}
      />
      {descriptor.label ? (
        <Text
          numberOfLines={1}
          style={[
            styles.statusIconLabel,
            { color: descriptor.color },
          ]}
        >
          {descriptor.label}
        </Text>
      ) : null}
    </View>
  );
}

function buildMetaTags(
  visibility: MetaTagVisibility,
  dateLabel: string | undefined,
  dateLabelAnchor: DateLabelAnchor,
  dateLabelDisplayMode: DateLabelDisplayMode,
  showOverdueMetaTags: boolean,
  listLabel: string | undefined,
  priorityLabel: string | undefined,
  tagLabels: string[] | undefined,
  createdAt: number | undefined,
  now: Date,
): MetaTagDescriptor[] {
  const tags: MetaTagDescriptor[] = [];
  const hasVisibleDateTag = Boolean(visibility.date && dateLabel);

  if (hasVisibleDateTag && dateLabel) {
    const lookupValue = formatDateFilterValue(dateLabel);
    const isOverdue = isOverdueStatusLabel(dateLabel)
      || isDateFilterOverdue(dateLabel, now, dateLabelAnchor);
    const isDueToday = !isOverdue && isDateFilterDueToday(dateLabel, now, dateLabelAnchor);
    const overdueLabel = showOverdueMetaTags
      ? formatOverdueDaysLabel(dateLabel, now, dateLabelAnchor)
      : null;
    const displayLabelParts = overdueLabel
      ? { primary: overdueLabel }
      : formatDateDisplayLabelParts(
        dateLabel,
        dateLabelDisplayMode,
        now,
        dateLabelAnchor,
      );
    tags.push({
      dateTone: isOverdue ? 'overdue' : isDueToday ? 'due' : undefined,
      displayLabel: displayLabelParts.primary,
      filterKey: 'date',
      lookupValue: lookupValue || dateLabel,
      secondaryLabel: displayLabelParts.secondary,
    });
  }

  if (visibility.list && listLabel) {
    const formattedListLabel = formatListLabel(listLabel);
    tags.push({
      displayLabel: formattedListLabel,
      filterKey: 'list',
      lookupValue: formattedListLabel,
    });
  }

  if (visibility.priority && priorityLabel) {
    tags.push({
      displayLabel: priorityLabel,
      filterKey: 'priority',
      lookupValue: priorityLabel,
    });
  }

  if (!hasVisibleDateTag && visibility.createdAt && typeof createdAt === 'number') {
    tags.push({
      displayLabel: formatCreatedAtMetaLabel(createdAt),
      filterKey: 'date',
      lookupValue: getCreatedAtMetaLookupValue(createdAt),
    });
  }

  if (visibility.tags) {
    tagLabels?.forEach((label) => {
      tags.push({
        displayLabel: `#${label}`,
        lookupValue: label,
      });
    });
  }

  return tags;
}

function buildStatusIcons(
  reminderValues: string[] | undefined,
  pinned: boolean | undefined,
  showReminderTimeLabel: boolean,
): StatusIconDescriptor[] {
  const { habitHours, time, repeat } = decodeTodoReminder(reminderValues ?? []);
  const icons: StatusIconDescriptor[] = [];

  if (habitHours) {
    icons.push({
      accessibilityLabel: `Routine ${formatHabitIntervalLabel(habitHours)}`,
      color: REMINDER_STATUS_COLOR,
      iconName: 'notifications-outline',
      id: 'reminder',
      label: formatHabitIntervalShortLabel(habitHours),
    });
  }

  if (time && !habitHours) {
    const reminderTimeLabel = formatReminderClockLabel(time);
    icons.push({
      accessibilityLabel: `Reminder ${reminderTimeLabel}`,
      color: REMINDER_STATUS_COLOR,
      iconName: 'notifications-outline',
      id: 'reminder',
      label: showReminderTimeLabel ? reminderTimeLabel : undefined,
    });
  }

  if (repeat !== 'none') {
    const repeatLabel = formatRepeatLabel(repeat);
    icons.push({
      accessibilityLabel: `Repeating ${repeatLabel}`,
      color: REPEAT_STATUS_COLOR,
      iconName: 'repeat-outline',
      id: 'repeat',
      label: repeatLabel,
    });
  }

  if (pinned) {
    icons.push({
      accessibilityLabel: 'Pinned todo',
      color: PIN_STATUS_COLOR,
      iconName: 'pin',
      id: 'pin',
    });
  }

  return icons;
}

function TodoMetaTagsComponent({
  createdAt,
  dateLabel,
  dateLabelAnchor,
  dateLabelDisplayMode = 'exact',
  dateStatusKey,
  done,
  filterColors,
  listLabel,
  pinned,
  priorityLabel,
  reminderValues,
  showOverdueMetaTags = true,
  showReminderTimeLabel = false,
  tagLabels,
  visibility,
  wrap = false,
}: TodoMetaTagsProps) {
  const tags = buildMetaTags(
    visibility,
    dateLabel,
    dateLabelAnchor,
    dateLabelDisplayMode,
    showOverdueMetaTags,
    listLabel,
    priorityLabel,
    tagLabels,
    createdAt,
    getDateForStatusKey(dateStatusKey),
  );
  const statusIcons = buildStatusIcons(reminderValues, pinned, showReminderTimeLabel);

  if (tags.length === 0 && statusIcons.length === 0) {
    return null;
  }

  return (
    <View style={[styles.metaRow, wrap && styles.metaRowWrap]}>
      {tags.map((descriptor) => (
        <MetaTag
          key={`${descriptor.filterKey}-${descriptor.lookupValue}-${descriptor.displayLabel}`}
          descriptor={descriptor}
          done={done}
          filterColors={filterColors}
        />
      ))}
      {statusIcons.map((descriptor) => (
        <StatusIcon
          key={descriptor.id}
          descriptor={descriptor}
          done={done}
        />
      ))}
    </View>
  );
}

export const TodoMetaTags = React.memo(TodoMetaTagsComponent);

const styles = StyleSheet.create({
  metaRow: {
    alignItems: 'center',
    alignSelf: 'stretch',
    flexDirection: 'row',
    flexWrap: 'nowrap',
    gap: 5,
    marginTop: 7,
    minWidth: 0,
    overflow: 'hidden',
    width: '100%',
  },
  metaRowWrap: {
    flexWrap: 'wrap',
    overflow: 'visible',
    rowGap: 6,
  },
  tag: {
    borderRadius: RADIUS_XS,
    flexShrink: 1,
    maxWidth: '100%',
    minWidth: 0,
    paddingHorizontal: 6.5,
    paddingVertical: 2.5,
  },
  tagDone: {
    opacity: 0.52,
  },
  dateTag: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
  },
  tagText: {
    flexShrink: 1,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 11,
    fontWeight: FONT_MEDIUM,
    includeFontPadding: false,
    lineHeight: 14,
    minWidth: 0,
  },
  dateTagText: {
    fontFamily: APP_FONT_FAMILY,
    fontSize: 11,
    fontWeight: FONT_SEMIBOLD,
    includeFontPadding: false,
    lineHeight: 14,
  },
  tagSecondaryText: {
    fontFamily: APP_FONT_FAMILY,
    fontSize: 10,
    includeFontPadding: false,
    lineHeight: 13,
    opacity: 0.82,
  },
  dateTagSecondaryText: {
    fontFamily: APP_FONT_FAMILY,
    fontSize: 10,
    fontWeight: FONT_MEDIUM,
    includeFontPadding: false,
    lineHeight: 13,
    opacity: 0.85,
  },
  tagTextDone: {
    opacity: 0.9,
  },
  statusIcon: {
    alignItems: 'center',
    borderRadius: RADIUS_XS,
    flexDirection: 'row',
    flexShrink: 0,
    gap: 3,
    height: 19,
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  statusIconWithLabel: {
    backgroundColor: '#F1F5FA',
    paddingHorizontal: 5.5,
  },
  statusIconLabel: {
    fontFamily: APP_FONT_FAMILY,
    fontSize: 10.5,
    fontWeight: FONT_MEDIUM,
    includeFontPadding: false,
    lineHeight: 14,
  },
  statusIconDone: {
    opacity: 0.52,
  },
});
