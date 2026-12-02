import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  Modal,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import {
  CUSTOM_DATE_LABEL,
  formatDateDisplayLabel,
  formatDateFilterLabel,
  getDateMenuClearValue,
  getDateMenuColorLookupValue,
  getDateMenuItemsForDateLabels,
  getDateMenuItemDisplayLabel,
  isDateMenuItemSelected,
  type DateLabelDisplayMode,
} from '../dates';
import {
  getFilterColorTheme,
  type FilterColorSettings,
} from '../filterColors';
import {
  formatMetaTagVisibilitySummary,
  META_TAG_KEYS,
  META_TAG_LABELS,
  type MetaTagKey,
  type MetaTagVisibility,
} from '../metaTags';
import {
  HABIT_ITEMS_FILTER_LABEL,
  hasHabitItemsFilter,
  hasRepeatingItemsFilter,
  REPEATING_ITEMS_FILTER_LABEL,
} from '../reminders';
import {
  type FilterConfigExpandedSections,
  type FilterConfigUiState,
  type TodoGroupMode,
  type TodoSortMode,
} from '../storage/appSettingsStore';
import {
  APP_FONT_FAMILY,
  FONT_MEDIUM,
  FONT_REGULAR,
  FONT_SEMIBOLD,
  RADIUS_LG,
  RADIUS_MD,
  THEME_ACCENT,
  THEME_ACCENT_SOFT,
  THEME_BG,
  THEME_BORDER,
  THEME_CARD,
  THEME_DANGER,
  THEME_DIVIDER,
  THEME_TEXT,
  THEME_TEXT_SECONDARY,
  THEME_TEXT_TERTIARY,
} from '../theme';
import {
  DATE_MENU_ITEMS,
  PRIORITY_MENU_ITEMS,
  TODO_GROUP_LABELS,
  TODO_GROUP_OPTIONS,
  TODO_SORT_LABELS,
  TODO_SORT_OPTIONS,
} from '../todoOptions';
import type { TodoFilters } from '../todos';

const SECTION_TOGGLE_HIT_SLOP = { bottom: 8, left: 8, right: 8, top: 8 };
const OPTION_ROW_HEIGHT = 50;
const FILTER_CONFIG_ONE_HANDED_SCROLL_RATIO = 0.7;
const TOP_SAFE_GAP = Platform.OS === 'android' ? (StatusBar.currentHeight ?? 0) + 8 : 0;

export type FilterConfigListItem = {
  depth: number;
  id: string;
  isSubsection: boolean;
  label: string;
  parentLabel?: string;
};

type FilterKey = 'list' | 'tag' | 'date' | 'priority';

type FilterConfigScreenProps = {
  visible: boolean;
  filters: TodoFilters;
  avoidedFilters: TodoFilters;
  availableTags: string[];
  filterColors: FilterColorSettings;
  listMenuItems: FilterConfigListItem[];
  sortMode: TodoSortMode;
  groupMode: TodoGroupMode;
  metaTagVisibility: MetaTagVisibility;
  resultCount: number;
  dateLabelDisplayMode: DateLabelDisplayMode;
  isListItemSelected: (item: FilterConfigListItem) => boolean;
  onUiStateChange: (updater: (current: FilterConfigUiState) => FilterConfigUiState) => void;
  onClose: () => void;
  onShowResults: () => void;
  onToggleFilter: (filterKey: FilterKey, value: string) => void;
  onToggleHabitItemsFilter: () => void;
  onToggleRepeatingItemsFilter: () => void;
  onDateMenuPress: (label: string) => void;
  onRemoveFilter: (filterKey: FilterKey, value: string) => void;
  onToggleListItem: (item: FilterConfigListItem) => void;
  onRemoveListItem: (item: FilterConfigListItem) => void;
  onSelectSort: (mode: TodoSortMode) => void;
  onSelectGroup: (mode: TodoGroupMode) => void;
  onToggleMetaTag: (key: MetaTagKey) => void;
  onClearFilters: () => void;
  onClearSection: (
    section: 'lists' | 'tags' | 'priority' | 'date' | 'sort' | 'group' | 'metaTags',
  ) => void;
  onToggleDateLabelDisplayMode: () => void;
  uiState: FilterConfigUiState;
};

const formatSelectionSummary = (values: string[], emptyLabel: string) => {
  if (values.length === 0) {
    return emptyLabel;
  }

  if (values.length === 1) {
    return values[0];
  }

  return `${values.length} selected`;
};

const DATE_LABEL_DISPLAY_MODE_LABELS: Record<DateLabelDisplayMode, string> = {
  exact: 'Exact',
  remaining: 'Remaining',
  both: 'Both',
};
const DATE_LABEL_DISPLAY_MODE_DESCRIPTIONS: Record<DateLabelDisplayMode, string> = {
  exact: 'Today, Tomorrow, Jun 5...',
  remaining: 'Today, Tomorrow, 3 days...',
  both: '3 days with Jun 5 shown smaller.',
};

const formatDateFilterDisplayLabel = (
  value: string,
  dateLabelDisplayMode: DateLabelDisplayMode,
): string => (
  dateLabelDisplayMode === 'exact'
    ? formatDateFilterLabel(value)
    : formatDateDisplayLabel(value, dateLabelDisplayMode)
);

const AccordionSection = ({
  title,
  subtitle,
  expanded,
  onToggle,
  onClear,
  canClear,
  children,
}: {
  title: string;
  subtitle: string;
  expanded: boolean;
  onToggle: () => void;
  onClear?: () => void;
  canClear?: boolean;
  children: React.ReactNode;
}) => (
  <View style={styles.section}>
    <View style={styles.sectionHeader}>
      <Pressable
        accessibilityLabel={`${expanded ? 'Collapse' : 'Expand'} ${title} section`}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={onToggle}
        style={({ pressed }) => [
          styles.sectionHeaderMain,
          pressed && styles.sectionHeaderPressed,
        ]}
      >
        <View style={styles.sectionHeaderTextWrap}>
          <Text style={styles.sectionTitle}>{title}</Text>
          <Text numberOfLines={1} style={styles.sectionSubtitle}>
            {subtitle}
          </Text>
        </View>
        <Ionicons
          color={THEME_TEXT_SECONDARY}
          name="chevron-down"
          size={17}
          style={[
            styles.sectionChevron,
            expanded && styles.sectionChevronExpanded,
          ]}
        />
      </Pressable>
      {canClear && onClear ? (
        <Pressable
          accessibilityLabel={`Clear ${title}`}
          accessibilityRole="button"
          hitSlop={SECTION_TOGGLE_HIT_SLOP}
          onPress={onClear}
          style={({ pressed }) => [
            styles.sectionClearButton,
            pressed && styles.sectionClearButtonPressed,
          ]}
        >
          <Ionicons color={THEME_TEXT_SECONDARY} name="close" size={18} />
        </Pressable>
      ) : null}
    </View>
    {expanded ? <View style={styles.sectionCard}>{children}</View> : null}
  </View>
);

export const FilterConfigScreen = ({
  visible,
  filters,
  avoidedFilters,
  availableTags,
  filterColors,
  listMenuItems,
  sortMode,
  groupMode,
  metaTagVisibility,
  resultCount,
  dateLabelDisplayMode,
  isListItemSelected,
  onUiStateChange,
  onClose,
  onShowResults,
  onToggleFilter,
  onToggleHabitItemsFilter,
  onToggleRepeatingItemsFilter,
  onDateMenuPress,
  onRemoveFilter,
  onToggleListItem,
  onRemoveListItem,
  onSelectSort,
  onSelectGroup,
  onToggleMetaTag,
  onClearFilters,
  onClearSection,
  onToggleDateLabelDisplayMode,
  uiState,
}: FilterConfigScreenProps) => {
  const scrollViewRef = useRef<ScrollView>(null);
  const wasVisibleRef = useRef(false);
  const scrollOffsetYRef = useRef(0);
  const { height: windowHeight } = useWindowDimensions();
  const formatActiveDateLabel = (value: string) => (
    formatDateFilterDisplayLabel(value, dateLabelDisplayMode)
  );
  const getDateMenuDisplayLabel = (menuLabel: string) =>
    getDateMenuItemDisplayLabel(menuLabel, filters.date, dateLabelDisplayMode);
  const habitItemsFilterActive = hasHabitItemsFilter(filters.reminder);
  const habitItemsFilterAvoided = hasHabitItemsFilter(avoidedFilters.reminder);
  const repeatingItemsFilterActive = hasRepeatingItemsFilter(filters.reminder);
  const repeatingItemsFilterAvoided = hasRepeatingItemsFilter(avoidedFilters.reminder);
  const activeListFilterLabels = [
    ...filters.list,
    ...avoidedFilters.list.map((value) => `Avoid ${value}`),
  ];
  const activePriorityFilterLabels = [
    ...filters.priority,
    ...avoidedFilters.priority.map((value) => `Avoid ${value}`),
  ];
  const activeTagFilterLabels = [
    ...filters.tag,
    ...avoidedFilters.tag.map((value) => `Avoid ${value}`),
  ];
  const activeDateFilterLabels = [
    ...filters.date.map((value) => formatActiveDateLabel(value)),
    ...(habitItemsFilterActive ? [HABIT_ITEMS_FILTER_LABEL] : []),
    ...(repeatingItemsFilterActive ? [REPEATING_ITEMS_FILTER_LABEL] : []),
    ...avoidedFilters.date.map((value) => `Avoid ${formatActiveDateLabel(value)}`),
    ...(habitItemsFilterAvoided ? [`Avoid ${HABIT_ITEMS_FILTER_LABEL}`] : []),
    ...(repeatingItemsFilterAvoided ? [`Avoid ${REPEATING_ITEMS_FILTER_LABEL}`] : []),
  ];
  const oneHandedScrollOffset = useMemo(
    () => Math.max(
      OPTION_ROW_HEIGHT,
      Math.round(
        (windowHeight * FILTER_CONFIG_ONE_HANDED_SCROLL_RATIO) /
          OPTION_ROW_HEIGHT,
      ) * OPTION_ROW_HEIGHT,
    ),
    [windowHeight],
  );
  const initialScrollOffsetY = uiState.scrollOffsetY ?? oneHandedScrollOffset;
  const scrollContentOffset = useMemo(
    () => ({ x: 0, y: initialScrollOffsetY }),
    [initialScrollOffsetY],
  );
  const scrollSpacerStyle = useMemo(
    () => ({ height: oneHandedScrollOffset }),
    [oneHandedScrollOffset],
  );
  const expandedSections = uiState.expandedSections;

  useEffect(() => {
    if (!visible) {
      wasVisibleRef.current = false;
      return undefined;
    }

    if (wasVisibleRef.current) {
      return undefined;
    }

    wasVisibleRef.current = true;
    const offsetY = uiState.scrollOffsetY ?? oneHandedScrollOffset;
    scrollOffsetYRef.current = offsetY;

    const frame = requestAnimationFrame(() => {
      scrollViewRef.current?.scrollTo({
        animated: false,
        y: offsetY,
      });
    });

    return () => cancelAnimationFrame(frame);
  }, [oneHandedScrollOffset, uiState.scrollOffsetY, visible]);

  const toggleSection = useCallback((section: keyof FilterConfigExpandedSections) => {
    onUiStateChange((current) => ({
      ...current,
      expandedSections: {
        ...current.expandedSections,
        [section]: !current.expandedSections[section],
      },
    }));
  }, [onUiStateChange]);

  const commitScrollOffset = useCallback((offsetY = scrollOffsetYRef.current) => {
    const nextOffsetY = Math.max(0, offsetY);

    onUiStateChange((current) => (
      current.scrollOffsetY !== null && Math.abs(current.scrollOffsetY - nextOffsetY) < 1
        ? current
        : { ...current, scrollOffsetY: nextOffsetY }
    ));
  }, [onUiStateChange]);

  const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollOffsetYRef.current = Math.max(0, event.nativeEvent.contentOffset.y);
  }, []);

  const handleScrollEnd = useCallback(() => {
    commitScrollOffset();
  }, [commitScrollOffset]);

  const handleClose = useCallback(() => {
    commitScrollOffset();
    onClose();
  }, [commitScrollOffset, onClose]);

  const handleShowResults = useCallback(() => {
    commitScrollOffset();
    onShowResults();
  }, [commitScrollOffset, onShowResults]);

  const renderOptionRow = useCallback(
    (
      key: string,
      label: string,
      selected: boolean,
      onPress: () => void,
      options?: {
        colorTheme?: ReturnType<typeof getFilterColorTheme>;
        indented?: boolean;
        marker?: string;
      },
    ) => (
      <Pressable
        key={key}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        onPress={onPress}
        style={({ pressed }) => [
          styles.optionRow,
          options?.indented && styles.optionRowIndented,
          (selected || pressed) && styles.optionRowSelected,
          options?.colorTheme && (selected || pressed) && {
            backgroundColor: options.colorTheme.tint,
            borderBottomColor: options.colorTheme.border,
          },
        ]}
      >
        <View style={styles.optionRowContent}>
          {options?.marker ? (
            <Text style={styles.subsectionMarker}>{options.marker}</Text>
          ) : options?.colorTheme ? (
            <View
              style={[
                styles.colorDot,
                { backgroundColor: options.colorTheme.accent },
              ]}
            />
          ) : (
            <View style={[styles.colorDot, styles.colorDotNoColor]} />
          )}
          <Text
            style={[
              styles.optionLabel,
              selected && styles.optionLabelSelected,
              options?.indented && styles.optionLabelSubsection,
            ]}
          >
            {label}
          </Text>
        </View>
        {selected ? (
          <Ionicons color={THEME_ACCENT} name="checkmark" size={18} style={styles.optionCheck} />
        ) : null}
      </Pressable>
    ),
    [],
  );

  const resultsLabel = resultCount === 1
    ? 'Show 1 result'
    : `Show ${resultCount} results`;

  if (!visible) {
    return null;
  }

  return (
    <Modal
      animationType="slide"
      onRequestClose={handleClose}
      presentationStyle="fullScreen"
      visible={visible}
    >
      <SafeAreaView style={styles.safeArea}>
        <StatusBar backgroundColor={THEME_BG} barStyle="dark-content" />
        <View style={styles.modal}>
          <View style={styles.header}>
            <View style={styles.headerTextWrap}>
              <Text style={styles.title}>Filters</Text>
              <Text style={styles.subtitle}>Configure how items are shown</Text>
            </View>
            <Pressable
              accessibilityLabel="Close filters"
              accessibilityRole="button"
              onPress={handleClose}
              style={({ pressed }) => [
                styles.closeButton,
                pressed && styles.closeButtonPressed,
              ]}
            >
              <Ionicons color={THEME_TEXT} name="close" size={21} />
            </Pressable>
          </View>

          <ScrollView
            ref={scrollViewRef}
            contentOffset={scrollContentOffset}
            contentContainerStyle={styles.bodyContent}
            keyboardShouldPersistTaps="handled"
            onMomentumScrollEnd={handleScrollEnd}
            onScroll={handleScroll}
            onScrollEndDrag={handleScrollEnd}
            overScrollMode="never"
            scrollEventThrottle={16}
            showsVerticalScrollIndicator={false}
            style={styles.body}
          >
          <View pointerEvents="none" style={scrollSpacerStyle} />
          <AccordionSection
            canClear={activeListFilterLabels.length > 0}
            expanded={expandedSections.lists}
            onClear={() => onClearSection('lists')}
            onToggle={() => toggleSection('lists')}
            subtitle={formatSelectionSummary(activeListFilterLabels, 'All lists')}
            title="Lists"
          >
            {expandedSections.lists ? listMenuItems.map((item) => {
              const selected = isListItemSelected(item);
              const listColorTheme = getFilterColorTheme(
                filterColors,
                'list',
                item.isSubsection && item.parentLabel ? item.parentLabel : item.label,
              );

              return (
                <View key={item.id} style={styles.selectableRow}>
                  {renderOptionRow(
                    item.id,
                    item.label,
                    selected,
                    () => onToggleListItem(item),
                    {
                      colorTheme: listColorTheme,
                      indented: item.depth > 0,
                      marker: item.isSubsection ? '└' : undefined,
                    },
                  )}
                  {selected ? (
                    <Pressable
                      accessibilityLabel={`Clear ${item.label}`}
                      accessibilityRole="button"
                      onPress={() => onRemoveListItem(item)}
                      style={({ pressed }) => [
                        styles.rowClearButton,
                        pressed && styles.sectionClearButtonPressed,
                      ]}
                    >
                      <Ionicons color={THEME_TEXT_SECONDARY} name="close" size={18} />
                    </Pressable>
                  ) : null}
                </View>
              );
            }) : null}
          </AccordionSection>

          <AccordionSection
            canClear={activeTagFilterLabels.length > 0}
            expanded={expandedSections.tags}
            onClear={() => onClearSection('tags')}
            onToggle={() => toggleSection('tags')}
            subtitle={formatSelectionSummary(activeTagFilterLabels, 'All tags')}
            title="Tags"
          >
            {expandedSections.tags && availableTags.length === 0 ? (
              <Text style={styles.emptySectionText}>No tags</Text>
            ) : expandedSections.tags ? availableTags.map((label) => renderOptionRow(
              `tag-${label}`,
              label,
              filters.tag.includes(label),
              () => onToggleFilter('tag', label),
            )) : null}
          </AccordionSection>

          <AccordionSection
            canClear={activePriorityFilterLabels.length > 0}
            expanded={expandedSections.priority}
            onClear={() => onClearSection('priority')}
            onToggle={() => toggleSection('priority')}
            subtitle={formatSelectionSummary(activePriorityFilterLabels, 'Any priority')}
            title="Priority"
          >
            {expandedSections.priority ? PRIORITY_MENU_ITEMS.map((label) => {
              const selected = filters.priority.includes(label);
              const colorTheme = getFilterColorTheme(filterColors, 'priority', label);

              return renderOptionRow(
                `priority-${label}`,
                label,
                selected,
                () => onToggleFilter('priority', label),
                { colorTheme },
              );
            }) : null}
          </AccordionSection>

          <AccordionSection
            canClear={activeDateFilterLabels.length > 0}
            expanded={expandedSections.date}
            onClear={() => onClearSection('date')}
            onToggle={() => toggleSection('date')}
            subtitle={formatSelectionSummary(
              activeDateFilterLabels,
              'Any date',
            )}
            title="Date"
          >
            {expandedSections.date ? <>
            <Pressable
              accessibilityLabel="Date label style"
              accessibilityRole="button"
              accessibilityValue={{ text: DATE_LABEL_DISPLAY_MODE_LABELS[dateLabelDisplayMode] }}
              onPress={onToggleDateLabelDisplayMode}
              style={({ pressed }) => [
                styles.dateDisplayModeRow,
                pressed && styles.optionRowSelected,
              ]}
            >
              <View style={styles.dateDisplayModeTextWrap}>
                <Text style={styles.optionLabel}>Date label style</Text>
                <Text style={styles.dateDisplayModeSubtitle}>
                  {DATE_LABEL_DISPLAY_MODE_DESCRIPTIONS[dateLabelDisplayMode]}
                </Text>
              </View>
              <Text style={styles.dateDisplayModeValue}>
                {DATE_LABEL_DISPLAY_MODE_LABELS[dateLabelDisplayMode]}
              </Text>
            </Pressable>
            {getDateMenuItemsForDateLabels(DATE_MENU_ITEMS, filters.date).map((label) => {
              const selected = isDateMenuItemSelected(label, filters.date);
              const displayLabel = getDateMenuDisplayLabel(label);
              const colorLookupValue = getDateMenuColorLookupValue(label, filters.date);
              const colorTheme = getFilterColorTheme(
                filterColors,
                'date',
                colorLookupValue,
              );
              const clearValue = getDateMenuClearValue(label, filters.date);

              return (
                <View key={`date-${label}`} style={styles.selectableRow}>
                  {renderOptionRow(
                    `date-${label}`,
                    displayLabel,
                    selected,
                    () => (
                      label === CUSTOM_DATE_LABEL
                        ? onDateMenuPress(label)
                        : onToggleFilter('date', label)
                    ),
                    { colorTheme },
                  )}
                  {selected && clearValue ? (
                    <Pressable
                      accessibilityLabel={`Clear ${displayLabel}`}
                      accessibilityRole="button"
                      onPress={() => onRemoveFilter('date', clearValue)}
                      style={({ pressed }) => [
                        styles.rowClearButton,
                        pressed && styles.sectionClearButtonPressed,
                      ]}
                    >
                      <Ionicons color={THEME_TEXT_SECONDARY} name="close" size={18} />
                    </Pressable>
                  ) : null}
                </View>
              );
            })}
            {renderOptionRow(
              'date-habit-items',
              HABIT_ITEMS_FILTER_LABEL,
              habitItemsFilterActive,
              onToggleHabitItemsFilter,
            )}
            {renderOptionRow(
              'date-repeating-items',
              REPEATING_ITEMS_FILTER_LABEL,
              repeatingItemsFilterActive,
              onToggleRepeatingItemsFilter,
            )}
            </> : null}
          </AccordionSection>

          <AccordionSection
            canClear={sortMode !== 'newest'}
            expanded={expandedSections.sort}
            onClear={() => onClearSection('sort')}
            onToggle={() => toggleSection('sort')}
            subtitle={TODO_SORT_LABELS[sortMode]}
            title="Sort"
          >
            {expandedSections.sort ? TODO_SORT_OPTIONS.map((item) => renderOptionRow(
              `sort-${item.mode}`,
              item.label,
              sortMode === item.mode,
              () => onSelectSort(item.mode),
            )) : null}
          </AccordionSection>

          <AccordionSection
            canClear={groupMode !== 'none'}
            expanded={expandedSections.group}
            onClear={() => onClearSection('group')}
            onToggle={() => toggleSection('group')}
            subtitle={TODO_GROUP_LABELS[groupMode]}
            title="Group"
          >
            {expandedSections.group ? TODO_GROUP_OPTIONS.map((item) => renderOptionRow(
              `group-${item.mode}`,
              item.label,
              groupMode === item.mode,
              () => onSelectGroup(item.mode),
            )) : null}
          </AccordionSection>

          <AccordionSection
            expanded={expandedSections.metaTags}
            onToggle={() => toggleSection('metaTags')}
            subtitle={formatMetaTagVisibilitySummary(metaTagVisibility)}
            title="Meta tags"
          >
            {expandedSections.metaTags ? META_TAG_KEYS.map((key) => renderOptionRow(
              `meta-${key}`,
              META_TAG_LABELS[key],
              metaTagVisibility[key],
              () => onToggleMetaTag(key),
            )) : null}
          </AccordionSection>

          <View style={styles.filterActionRow}>
            <Pressable
              accessibilityLabel="Clear all filters"
              accessibilityRole="button"
              onPress={onClearFilters}
              style={({ pressed }) => [
                styles.filterActionLink,
                pressed && styles.sectionHeaderPressed,
              ]}
            >
              <Text style={styles.clearAllText}>Clear filters</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={handleClose}
              style={({ pressed }) => [
                styles.filterActionLink,
                pressed && styles.sectionHeaderPressed,
              ]}
            >
              <Text style={styles.closePageText}>Close page</Text>
            </Pressable>
          </View>
          <View pointerEvents="none" style={scrollSpacerStyle} />
        </ScrollView>

        <View style={styles.footer}>
          <Pressable
            accessibilityRole="button"
            onPress={handleShowResults}
            style={({ pressed }) => [
              styles.showResultsButton,
              pressed && styles.showResultsButtonPressed,
            ]}
          >
            <Text style={styles.showResultsButtonText}>{resultsLabel}</Text>
          </Pressable>
        </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    backgroundColor: THEME_BG,
    flex: 1,
    paddingTop: TOP_SAFE_GAP,
  },
  modal: {
    flex: 1,
    backgroundColor: THEME_BG,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    paddingBottom: 16,
    paddingHorizontal: 18,
    paddingTop: 10,
  },
  headerTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    color: THEME_TEXT,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 24,
    fontWeight: FONT_SEMIBOLD,
    includeFontPadding: false,
    letterSpacing: -0.3,
    lineHeight: 30,
  },
  subtitle: {
    color: THEME_TEXT_SECONDARY,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 13,
    fontWeight: FONT_REGULAR,
    includeFontPadding: false,
    lineHeight: 18,
    marginTop: 3,
  },
  closeButton: {
    alignItems: 'center',
    backgroundColor: THEME_CARD,
    borderColor: THEME_BORDER,
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    height: 38,
    justifyContent: 'center',
    width: 38,
  },
  closeButtonPressed: {
    opacity: 0.72,
    transform: [{ scale: 0.96 }],
  },
  closeIcon: {
    color: THEME_TEXT,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 23,
    fontWeight: FONT_REGULAR,
    includeFontPadding: false,
    lineHeight: 24,
    marginTop: -1,
  },
  body: {
    flex: 1,
  },
  bodyContent: {
    paddingBottom: 24,
    paddingHorizontal: 16,
    paddingTop: 4,
  },
  section: {
    marginBottom: 16,
  },
  sectionHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  sectionHeaderMain: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: 10,
    minHeight: 44,
    minWidth: 0,
  },
  sectionHeaderPressed: {
    opacity: 0.72,
  },
  sectionHeaderTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  sectionTitle: {
    color: THEME_TEXT,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 16.5,
    fontWeight: FONT_SEMIBOLD,
    includeFontPadding: false,
    letterSpacing: -0.15,
    lineHeight: 22,
  },
  sectionSubtitle: {
    color: THEME_TEXT_SECONDARY,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 12.5,
    fontWeight: FONT_REGULAR,
    includeFontPadding: false,
    lineHeight: 17,
    marginTop: 2,
  },
  sectionChevron: {
    transform: [{ rotate: '0deg' }],
  },
  sectionChevronExpanded: {
    transform: [{ rotate: '180deg' }],
  },
  sectionClearButton: {
    alignItems: 'center',
    height: 36,
    justifyContent: 'center',
    width: 36,
  },
  sectionClearButtonPressed: {
    opacity: 0.72,
  },
  sectionClearButtonText: {
    color: THEME_TEXT_SECONDARY,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 22,
    fontWeight: FONT_REGULAR,
    lineHeight: 22,
  },
  sectionCard: {
    backgroundColor: THEME_CARD,
    borderColor: THEME_BORDER,
    borderRadius: RADIUS_LG,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    paddingVertical: 2,
  },
  optionRow: {
    alignItems: 'center',
    borderBottomColor: THEME_DIVIDER,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: OPTION_ROW_HEIGHT,
    paddingHorizontal: 16,
  },
  optionRowIndented: {
    paddingLeft: 24,
  },
  optionRowSelected: {
    backgroundColor: THEME_ACCENT_SOFT,
  },
  optionRowContent: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: 10,
    minWidth: 0,
  },
  optionLabel: {
    color: THEME_TEXT,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 15,
    fontWeight: FONT_REGULAR,
    includeFontPadding: false,
    lineHeight: 20,
  },
  optionLabelSelected: {
    color: THEME_ACCENT,
    fontWeight: FONT_SEMIBOLD,
  },
  optionLabelSubsection: {
    color: THEME_TEXT_SECONDARY,
    fontSize: 14,
  },
  optionCheck: {
    marginLeft: 12,
  },
  emptySectionText: {
    color: THEME_TEXT_SECONDARY,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 14,
    fontWeight: FONT_REGULAR,
    lineHeight: 20,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  subsectionMarker: {
    color: THEME_TEXT_TERTIARY,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 14,
    lineHeight: 18,
    width: 16,
  },
  colorDot: {
    borderRadius: 6,
    flexShrink: 0,
    height: 10,
    width: 10,
  },
  colorDotNoColor: {
    backgroundColor: 'transparent',
    borderColor: THEME_TEXT_TERTIARY,
    borderWidth: StyleSheet.hairlineWidth,
  },
  dateDisplayModeRow: {
    alignItems: 'center',
    borderBottomColor: THEME_DIVIDER,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: OPTION_ROW_HEIGHT,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  dateDisplayModeTextWrap: {
    flex: 1,
    minWidth: 0,
    paddingRight: 8,
  },
  dateDisplayModeSubtitle: {
    color: THEME_TEXT_SECONDARY,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 12,
    fontWeight: FONT_REGULAR,
    lineHeight: 16,
    marginTop: 2,
  },
  dateDisplayModeValue: {
    color: THEME_ACCENT,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 13,
    fontWeight: FONT_SEMIBOLD,
    includeFontPadding: false,
    lineHeight: 18,
  },
  selectableRow: {
    position: 'relative',
  },
  rowClearButton: {
    alignItems: 'center',
    height: 34,
    justifyContent: 'center',
    position: 'absolute',
    right: 10,
    top: (OPTION_ROW_HEIGHT - 34) / 2,
    width: 34,
  },
  rowClearButtonText: {
    color: THEME_TEXT_SECONDARY,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 20,
    fontWeight: FONT_REGULAR,
    lineHeight: 20,
  },
  filterActionRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 44,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  filterActionLink: {
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 4,
  },
  closePageText: {
    color: THEME_ACCENT,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 14.5,
    fontWeight: FONT_SEMIBOLD,
    includeFontPadding: false,
    lineHeight: 20,
  },
  clearAllText: {
    color: THEME_DANGER,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 14.5,
    fontWeight: FONT_SEMIBOLD,
    includeFontPadding: false,
    lineHeight: 20,
  },
  footer: {
    backgroundColor: THEME_CARD,
    borderTopColor: THEME_BORDER,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingBottom: 14,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  showResultsButton: {
    alignItems: 'center',
    backgroundColor: THEME_ACCENT,
    borderRadius: RADIUS_MD,
    justifyContent: 'center',
    minHeight: 50,
    paddingHorizontal: 16,
  },
  showResultsButtonPressed: {
    opacity: 0.82,
    transform: [{ scale: 0.99 }],
  },
  showResultsButtonText: {
    color: '#FFFFFF',
    fontFamily: APP_FONT_FAMILY,
    fontSize: 15.5,
    fontWeight: FONT_SEMIBOLD,
    includeFontPadding: false,
    lineHeight: 20,
  },
});
