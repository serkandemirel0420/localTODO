import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { REPEAT_PRESETS, type RepeatPreset } from '../reminders';
import {
  APP_FONT_FAMILY,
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
  THEME_SURFACE_SUBTLE,
  THEME_TEXT,
} from '../theme';

const ACCENT = THEME_ACCENT;

type RepeatReminderModalProps = {
  visible: boolean;
  value: RepeatPreset;
  onClose: () => void;
  onConfirm: (value: RepeatPreset) => void;
};

export const RepeatReminderModal = React.memo(function RepeatReminderModal({
  visible,
  value,
  onClose,
  onConfirm,
}: RepeatReminderModalProps) {
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    if (!visible) {
      return;
    }

    setDraft(value);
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
          accessibilityLabel="Dismiss repeat settings"
          onPress={onClose}
          style={styles.backdrop}
        />
        <View style={styles.card}>
          <Text style={styles.title}>Repeating</Text>

          {REPEAT_PRESETS.map((preset) => {
            const selected = draft === preset.id;

            return (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected }}
                key={preset.id}
                onPress={() => setDraft(preset.id)}
                style={({ pressed }) => [
                  styles.row,
                  selected && styles.rowSelected,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.rowLabel, selected && styles.rowLabelSelected]}>
                  {preset.label}
                </Text>
                {selected ? (
                  <Ionicons color={ACCENT} name="checkmark" size={20} />
                ) : null}
              </Pressable>
            );
          })}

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
    maxWidth: 360,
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
    paddingBottom: 10,
    paddingHorizontal: 20,
  },
  row: {
    alignItems: 'center',
    borderRadius: RADIUS_SM,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginHorizontal: 12,
    marginVertical: 1,
    minHeight: 46,
    paddingHorizontal: 12,
  },
  rowSelected: {
    backgroundColor: THEME_ACCENT_SOFT,
  },
  pressed: {
    backgroundColor: THEME_SURFACE_SUBTLE,
  },
  actionPressed: {
    opacity: 0.82,
    transform: [{ scale: 0.98 }],
  },
  rowLabel: {
    color: THEME_TEXT,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 15.5,
    fontWeight: FONT_REGULAR,
    includeFontPadding: false,
  },
  rowLabelSelected: {
    color: ACCENT,
    fontWeight: FONT_SEMIBOLD,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    paddingBottom: 18,
    paddingHorizontal: 18,
    paddingTop: 14,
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
