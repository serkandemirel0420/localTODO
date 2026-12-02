import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  GestureHandlerRootView,
  PanGestureHandler,
  State,
  type PanGestureHandlerStateChangeEvent,
} from 'react-native-gesture-handler';

import {
  buildCalendarMonthGrid,
  formatCalendarMonthTitle,
  getISOWeekNumber,
  isSameCalendarDay,
  startOfDay,
} from '../dates';
import {
  APP_FONT_FAMILY,
  FONT_MEDIUM,
  FONT_SEMIBOLD,
  RADIUS_MD,
  RADIUS_PILL,
  RADIUS_XL,
  THEME_ACCENT,
  THEME_ACCENT_SOFT,
  THEME_BACKDROP,
  THEME_BORDER,
  THEME_CARD,
  THEME_SURFACE_SUBTLE,
  THEME_TEXT,
  THEME_TEXT_SECONDARY,
  THEME_TEXT_TERTIARY,
} from '../theme';

const ACCENT = THEME_ACCENT;
const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const CARD_HORIZONTAL_PADDING = 16;
const SWIPE_DISTANCE_THRESHOLD = 44;
const SWIPE_VELOCITY_THRESHOLD = 360;
const MONTH_SLIDE_MS = 130;
const DAY_MS = 24 * 60 * 60 * 1000;

const getCalendarDayOffset = (date: Date, today: Date): number => {
  const dateUtc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());

  return Math.round((dateUtc - todayUtc) / DAY_MS);
};

const formatCalendarDayOffsetAccessibilityLabel = (dayOffset: number): string => {
  if (dayOffset === 0) {
    return 'Today';
  }

  const dayCount = Math.abs(dayOffset);
  const unit = dayCount === 1 ? 'day' : 'days';
  return dayOffset > 0
    ? `${dayCount} ${unit} later`
    : `${dayCount} ${unit} ago`;
};

type SimpleCalendarModalProps = {
  visible: boolean;
  value: Date;
  onClose: () => void;
  onClear?: () => void;
  onSelectDate: (date: Date) => void;
};

const startOfCalendarMonth = (date: Date) => {
  const next = startOfDay(date);
  next.setDate(1);
  return next;
};

const addCalendarMonths = (date: Date, delta: number) => {
  const next = startOfCalendarMonth(date);
  next.setMonth(next.getMonth() + delta);
  return startOfCalendarMonth(next);
};

type CalendarMonthPaneProps = {
  month: Date;
  onSelectDay: (date: Date) => void;
  selectedDate: Date;
  today: Date;
  width: number;
};

const CalendarMonthPane = React.memo(function CalendarMonthPane({
  month,
  onSelectDay,
  selectedDate,
  today,
  width,
}: CalendarMonthPaneProps) {
  const calendarWeeks = useMemo(
    () => buildCalendarMonthGrid(month),
    [month],
  );

  return (
    <View style={[styles.monthPane, { width }]}>
      {calendarWeeks.map((week, weekIndex) => (
        <View
          key={`${month.getFullYear()}-${month.getMonth()}-${weekIndex}`}
          style={styles.weekRow}
        >
          {week.map((cell) => {
            const selected = isSameCalendarDay(cell.date, selectedDate);
            const isToday = isSameCalendarDay(cell.date, today);
            const dayOffset = getCalendarDayOffset(cell.date, today);
            const dayAccessibilityLabel = cell.date.toLocaleDateString(undefined, {
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            });

            return (
              <View key={cell.date.toISOString()} style={styles.dayColumn}>
                <Pressable
                  accessibilityLabel={`${dayAccessibilityLabel}, ${formatCalendarDayOffsetAccessibilityLabel(dayOffset)}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => onSelectDay(cell.date)}
                  style={styles.dayPressable}
                >
                  <View
                    style={[
                      styles.dayInner,
                      selected && styles.dayInnerSelected,
                      !selected && isToday && styles.dayInnerToday,
                    ]}
                  >
                    <Text
                      style={[
                        styles.dayText,
                        !cell.inCurrentMonth && styles.dayTextMuted,
                        !selected && isToday && styles.dayTextToday,
                        selected && styles.dayTextSelected,
                      ]}
                    >
                      {cell.date.getDate()}
                    </Text>
                  </View>
                </Pressable>
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
});

export const SimpleCalendarModal = React.memo(function SimpleCalendarModal({
  visible,
  value,
  onClose,
  onClear,
  onSelectDate,
}: SimpleCalendarModalProps) {
  const { width: windowWidth } = useWindowDimensions();
  const cardWidth = Math.min(windowWidth - 48, 360);
  const gridWidth = Math.max(cardWidth - CARD_HORIZONTAL_PADDING * 2, 0);

  const [visibleMonth, setVisibleMonth] = useState(() => startOfCalendarMonth(value));
  const [selectedDate, setSelectedDate] = useState(() => startOfDay(value));
  const [settlingMonth, setSettlingMonth] = useState<Date | null>(null);
  const panX = useRef(new Animated.Value(0)).current;
  const isTransitioning = useRef(false);
  const visibleMonthRef = useRef(visibleMonth);

  useEffect(() => {
    if (!visible) {
      return;
    }

    const next = startOfDay(value);
    const nextMonth = startOfCalendarMonth(next);
    visibleMonthRef.current = nextMonth;
    setVisibleMonth(nextMonth);
    setSelectedDate(next);
    setSettlingMonth(null);
    panX.setValue(0);
    isTransitioning.current = false;
  }, [panX, value, visible]);

  useEffect(() => {
    visibleMonthRef.current = visibleMonth;
  }, [visibleMonth]);

  const today = useMemo(() => startOfDay(new Date()), [visible]);

  const visibleMonths = useMemo(
    () => [
      addCalendarMonths(visibleMonth, -1),
      visibleMonth,
      addCalendarMonths(visibleMonth, 1),
    ],
    [visibleMonth],
  );

  const runMonthTransition = useCallback((delta: number, duration = MONTH_SLIDE_MS) => {
    const direction = delta > 0 ? 1 : -1;
    const width = gridWidth;

    if (isTransitioning.current) {
      return;
    }

    if (width <= 0) {
      const nextMonth = addCalendarMonths(visibleMonthRef.current, direction);
      visibleMonthRef.current = nextMonth;
      setVisibleMonth(nextMonth);
      return;
    }

    isTransitioning.current = true;
    const targetOffset = direction > 0 ? -width : width;

    Animated.timing(panX, {
      duration,
      easing: Easing.out(Easing.cubic),
      toValue: targetOffset,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        const nextMonth = addCalendarMonths(visibleMonthRef.current, direction);
        setSettlingMonth(nextMonth);

        requestAnimationFrame(() => {
          visibleMonthRef.current = nextMonth;
          setVisibleMonth(nextMonth);
          panX.setValue(0);

          requestAnimationFrame(() => {
            setSettlingMonth(null);
            isTransitioning.current = false;
          });
        });
        return;
      }

      panX.setValue(0);
      isTransitioning.current = false;
    });
  }, [gridWidth, panX]);

  const onGestureEvent = useMemo(
    () => Animated.event(
      [{ nativeEvent: { translationX: panX } }],
      { useNativeDriver: true },
    ),
    [panX],
  );

  const handleSwipeStateChange = useCallback((event: PanGestureHandlerStateChangeEvent) => {
    const { state, translationX: dx, velocityX: vx } = event.nativeEvent;

    if (state === State.BEGAN) {
      if (isTransitioning.current) {
        return;
      }
      panX.stopAnimation();
      return;
    }

    if (state !== State.END && state !== State.CANCELLED && state !== State.FAILED) {
      return;
    }

    if (isTransitioning.current) {
      return;
    }

    const width = gridWidth;
    if (width <= 0) {
      panX.setValue(0);
      return;
    }

    const swipedNext = dx <= -SWIPE_DISTANCE_THRESHOLD || vx <= -SWIPE_VELOCITY_THRESHOLD;
    const swipedPrev = dx >= SWIPE_DISTANCE_THRESHOLD || vx >= SWIPE_VELOCITY_THRESHOLD;

    if (swipedNext) {
      runMonthTransition(1);
      return;
    }

    if (swipedPrev) {
      runMonthTransition(-1);
      return;
    }

    Animated.spring(panX, {
      friction: 9,
      tension: 80,
      toValue: 0,
      useNativeDriver: true,
    }).start();
  }, [gridWidth, panX, runMonthTransition]);

  const handleSelectDay = useCallback((date: Date) => {
    const next = startOfDay(date);
    setSelectedDate(next);
    onSelectDate(next);
  }, [onSelectDate]);

  const selectedDayOffset = getCalendarDayOffset(selectedDate, today);
  const selectedWeekNumber = getISOWeekNumber(selectedDate);
  const isSelectedToday = isSameCalendarDay(selectedDate, today);

  return (
    <Modal
      animationType="fade"
      onRequestClose={onClose}
      transparent
      visible={visible}
    >
      <GestureHandlerRootView style={styles.root}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss calendar"
          onPress={onClose}
          style={styles.backdrop}
        />
        <View style={[styles.card, { width: cardWidth }]}>
          <View style={styles.header}>
            <View style={styles.headerTitleGroup}>
              <Text style={styles.monthTitle}>{formatCalendarMonthTitle(visibleMonth)}</Text>
              <Text style={styles.monthSubtitle}>
                {formatCalendarDayOffsetAccessibilityLabel(selectedDayOffset)} · W{selectedWeekNumber}
              </Text>
            </View>
            <View style={styles.monthNav}>
              {!isSelectedToday ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Jump to today"
                  hitSlop={6}
                  onPress={() => handleSelectDay(today)}
                  style={({ pressed }) => [styles.todayChip, pressed && styles.pressed]}
                >
                  <Text style={styles.todayChipText}>Today</Text>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Previous month"
                hitSlop={6}
                onPress={() => runMonthTransition(-1)}
                style={({ pressed }) => [styles.navButton, pressed && styles.pressed]}
              >
                <Ionicons color={THEME_TEXT_SECONDARY} name="chevron-back" size={19} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Next month"
                hitSlop={6}
                onPress={() => runMonthTransition(1)}
                style={({ pressed }) => [styles.navButton, pressed && styles.pressed]}
              >
                <Ionicons color={THEME_TEXT_SECONDARY} name="chevron-forward" size={19} />
              </Pressable>
              {onClear ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear date"
                  hitSlop={6}
                  onPress={onClear}
                  style={({ pressed }) => [styles.navButton, pressed && styles.pressed]}
                >
                  <Ionicons color={THEME_TEXT_SECONDARY} name="close" size={19} />
                </Pressable>
              ) : null}
            </View>
          </View>

          <View style={styles.weekdayRow}>
            {WEEKDAY_LABELS.map((label) => (
              <View key={label} style={styles.dayColumn}>
                <Text style={styles.weekdayLabel}>{label}</Text>
              </View>
            ))}
          </View>

          <PanGestureHandler
            activeOffsetX={[-12, 12]}
            failOffsetY={[-16, 16]}
            onGestureEvent={onGestureEvent}
            onHandlerStateChange={handleSwipeStateChange}
          >
            <Animated.View
              collapsable={false}
              style={styles.calendarViewport}
            >
              <Animated.View
                style={[
                  styles.calendarStrip,
                  {
                    marginLeft: -gridWidth,
                    width: gridWidth * 3,
                    transform: [{ translateX: panX }],
                  },
                ]}
              >
                {visibleMonths.map((month) => (
                  <CalendarMonthPane
                    key={`${month.getFullYear()}-${month.getMonth()}`}
                    month={month}
                    onSelectDay={handleSelectDay}
                    selectedDate={selectedDate}
                    today={today}
                    width={gridWidth}
                  />
                ))}
              </Animated.View>
              {settlingMonth ? (
                <View pointerEvents="none" style={styles.settlingMonthOverlay}>
                  <CalendarMonthPane
                    month={settlingMonth}
                    onSelectDay={handleSelectDay}
                    selectedDate={selectedDate}
                    today={today}
                    width={gridWidth}
                  />
                </View>
              ) : null}
            </Animated.View>
          </PanGestureHandler>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}, (prev, next) => !prev.visible && !next.visible);

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: THEME_BACKDROP,
  },
  card: {
    backgroundColor: THEME_CARD,
    borderColor: THEME_BORDER,
    borderRadius: RADIUS_XL,
    borderWidth: StyleSheet.hairlineWidth,
    elevation: 10,
    overflow: 'hidden',
    paddingBottom: 18,
    paddingHorizontal: CARD_HORIZONTAL_PADDING,
    paddingTop: 20,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.14,
    shadowRadius: 24,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  headerTitleGroup: {
    flex: 1,
    minWidth: 0,
    paddingRight: 8,
  },
  monthTitle: {
    color: THEME_TEXT,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 20,
    fontWeight: FONT_SEMIBOLD,
    includeFontPadding: false,
    letterSpacing: -0.3,
  },
  monthSubtitle: {
    color: THEME_TEXT_SECONDARY,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 12,
    fontWeight: FONT_MEDIUM,
    includeFontPadding: false,
    marginTop: 2,
  },
  monthNav: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 4,
  },
  todayChip: {
    alignItems: 'center',
    backgroundColor: THEME_ACCENT_SOFT,
    borderRadius: RADIUS_PILL,
    height: 30,
    justifyContent: 'center',
    marginRight: 2,
    paddingHorizontal: 10,
  },
  todayChipText: {
    color: ACCENT,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 12,
    fontWeight: FONT_SEMIBOLD,
    includeFontPadding: false,
  },
  navButton: {
    alignItems: 'center',
    backgroundColor: THEME_SURFACE_SUBTLE,
    borderRadius: 16,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  pressed: {
    opacity: 0.72,
  },
  weekdayRow: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  weekdayLabel: {
    color: THEME_TEXT_TERTIARY,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 12,
    fontWeight: FONT_SEMIBOLD,
    includeFontPadding: false,
    textAlign: 'center',
  },
  calendarViewport: {
    overflow: 'hidden',
    position: 'relative',
  },
  calendarStrip: {
    flexDirection: 'row',
  },
  settlingMonthOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: THEME_CARD,
  },
  monthPane: {
    flexShrink: 0,
  },
  weekRow: {
    flexDirection: 'row',
    marginBottom: 4,
  },
  dayColumn: {
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
  },
  dayPressable: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 42,
    width: '100%',
  },
  dayInner: {
    alignItems: 'center',
    borderRadius: RADIUS_MD,
    height: 38,
    justifyContent: 'center',
    width: 38,
  },
  dayInnerSelected: {
    backgroundColor: ACCENT,
  },
  dayInnerToday: {
    backgroundColor: THEME_ACCENT_SOFT,
  },
  dayText: {
    color: THEME_TEXT,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 15,
    fontWeight: FONT_MEDIUM,
    includeFontPadding: false,
    lineHeight: 19,
  },
  dayTextMuted: {
    color: '#CBD5E1',
  },
  dayTextToday: {
    color: ACCENT,
    fontWeight: FONT_SEMIBOLD,
  },
  dayTextSelected: {
    color: '#FFFFFF',
    fontWeight: FONT_SEMIBOLD,
  },
});
