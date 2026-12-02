import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  DEFAULT_HABIT_INTERVAL,
  formatHabitIntervalShortLabel,
  HABIT_INTERVAL_VALUES,
  type HabitInterval,
} from '../reminders';
import {
  APP_FONT_FAMILY,
  FONT_MEDIUM,
  FONT_REGULAR,
  FONT_SEMIBOLD,
  RADIUS_MD,
  RADIUS_SM,
  RADIUS_XL,
  THEME_ACCENT,
  THEME_ACCENT_SOFT,
  THEME_BACKDROP,
  THEME_BORDER,
  THEME_CARD,
  THEME_DANGER,
  THEME_SURFACE_SUBTLE,
  THEME_TEXT,
  THEME_TEXT_SECONDARY,
} from '../theme';

const ACCENT = THEME_ACCENT;

type HabitReminderModalProps = {
  visible: boolean;
  value: HabitInterval | null;
  onClose: () => void;
  onConfirm: (value: HabitInterval | null) => void;
};

export const HabitReminderModal = React.memo(function HabitReminderModal({
  visible,
  value,
  onClose,
  onConfirm,
}: HabitReminderModalProps) {
  const [draft, setDraft] = useState<HabitInterval | null>(
    value ?? DEFAULT_HABIT_INTERVAL,
  );

  useEffect(() => {
    if (!visible) {
      return;
    }

    setDraft(value ?? DEFAULT_HABIT_INTERVAL);
  }, [value, visible]);

  return (
    <Modal
      animationType="fade"
      onRequestClose={onClose}
      transparent
      visible={visible}
    >
      <View style={styles.root}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss routine settings"
          onPress={onClose}
          style={styles.backdrop}
        />
        <View style={styles.card}>
          <Text style={styles.title}>Routine interval</Text>
          <Text style={styles.subtitle}>Choose how often this routine repeats.</Text>

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: draft === null }}
            onPress={() => setDraft(null)}
            style={({ pressed }) => [styles.noneRow, pressed && styles.pressed]}
          >
            <Text style={[
              styles.rowLabel,
              value !== null && styles.removeLabel,
              draft === null && styles.rowLabelSelected,
            ]}>
              {value !== null ? 'Remove routine' : 'No routine'}
            </Text>
            {draft === null ? (
              <Ionicons color={ACCENT} name="checkmark" size={20} />
            ) : null}
          </Pressable>

          <View style={styles.intervalGrid}>
            {HABIT_INTERVAL_VALUES.map((interval) => {
              const selected = draft === interval;

              return (
                <View key={interval} style={styles.intervalCell}>
                  <Pressable
                    accessibilityLabel={`Routine interval ${interval}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setDraft(interval)}
                    style={({ pressed }) => [
                      styles.intervalButton,
                      selected && styles.intervalButtonSelected,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[
                      styles.intervalLabel,
                      selected && styles.rowLabelSelected,
                    ]}>
                      {formatHabitIntervalShortLabel(interval)}
                    </Text>
                  </Pressable>
                </View>
              );
            })}
          </View>

          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              onPress={onClose}
              style={({ pressed }) => [styles.actionButton, styles.actionButtonSecondary, pressed && styles.actionPressed]}
            >
              <Text style={styles.actionTextSecondary}>Cancel</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => onConfirm(draft)}
              style={({ pressed }) => [styles.actionButton, styles.actionButtonPrimary, pressed && styles.actionPressed]}
            >
              <Text style={styles.actionTextPrimary}>Save</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}, (prev, next) => !prev.visible && !next.visible);

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: THEME_BACKDROP,
  },
  card: {
    alignSelf: 'center',
    backgroundColor: THEME_CARD,
    borderColor: THEME_BORDER,
    borderRadius: RADIUS_XL,
    borderWidth: StyleSheet.hairlineWidth,
    elevation: 10,
    maxWidth: 380,
    overflow: 'hidden',
    paddingTop: 20,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.14,
    shadowRadius: 24,
    width: '100%',
  },
  title: {
    color: THEME_TEXT,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 19,
    fontWeight: FONT_SEMIBOLD,
    includeFontPadding: false,
    paddingBottom: 4,
    paddingHorizontal: 20,
  },
  subtitle: {
    color: THEME_TEXT_SECONDARY,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 13.5,
    fontWeight: FONT_REGULAR,
    lineHeight: 19,
    paddingBottom: 8,
    paddingHorizontal: 20,
  },
  noneRow: {
    alignItems: 'center',
    borderRadius: RADIUS_SM,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginHorizontal: 14,
    minHeight: 44,
    paddingHorizontal: 10,
  },
  intervalGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  intervalCell: {
    padding: 4,
    width: '25%',
  },
  intervalButton: {
    alignItems: 'center',
    backgroundColor: THEME_SURFACE_SUBTLE,
    borderColor: 'transparent',
    borderRadius: RADIUS_MD,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 44,
  },
  intervalButtonSelected: {
    backgroundColor: THEME_ACCENT_SOFT,
    borderColor: ACCENT,
  },
  pressed: {
    opacity: 0.76,
  },
  actionPressed: {
    opacity: 0.82,
    transform: [{ scale: 0.98 }],
  },
  rowLabel: {
    color: THEME_TEXT,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 15,
    fontWeight: FONT_REGULAR,
    includeFontPadding: false,
  },
  rowLabelSelected: {
    color: ACCENT,
    fontWeight: FONT_SEMIBOLD,
  },
  removeLabel: {
    color: THEME_DANGER,
  },
  intervalLabel: {
    color: THEME_TEXT,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 14.5,
    fontWeight: FONT_MEDIUM,
    includeFontPadding: false,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    paddingBottom: 18,
    paddingHorizontal: 18,
    paddingTop: 12,
  },
  actionButton: {
    alignItems: 'center',
    borderRadius: RADIUS_MD,
    flex: 1,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 14,
  },
  actionButtonSecondary: {
    backgroundColor: THEME_SURFACE_SUBTLE,
  },
  actionButtonPrimary: {
    backgroundColor: ACCENT,
  },
  actionTextSecondary: {
    color: THEME_TEXT,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 14.5,
    fontWeight: FONT_SEMIBOLD,
    includeFontPadding: false,
  },
  actionTextPrimary: {
    color: '#FFFFFF',
    fontFamily: APP_FONT_FAMILY,
    fontSize: 14.5,
    fontWeight: FONT_SEMIBOLD,
    includeFontPadding: false,
  },
});
