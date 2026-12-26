import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { formatReminderInterval, QUICK_NOTE_REMINDER_MINUTES, type QuickNote } from '../quickNotes';
import {
  APP_FONT_FAMILY,
  FONT_MEDIUM,
  FONT_REGULAR,
  FONT_SEMIBOLD,
  RADIUS_MD,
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

export function QuickNoteReminderModal({ note, onClose, onConfirm }: {
  note: QuickNote;
  onClose: () => void;
  /** Minutes between reminders, or zero to stop. */
  onConfirm: (everyMinutes: number) => void;
}) {
  const [draft, setDraft] = useState(note.remindEvery ?? 60);
  const first = new Date(Date.now() + draft * 60_000);
  const firstTime = first.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const afterMidnight = first.getDate() !== new Date().getDate();

  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible>
      <View style={styles.root}>
        <Pressable accessibilityRole="button" accessibilityLabel="Dismiss reminder" onPress={onClose} style={styles.backdrop} />
        <View style={styles.card}>
          <Text style={styles.title}>Remind me today every</Text>
          <Text style={styles.subtitle}>
            {afterMidnight ? `Once at ${firstTime}, after midnight.` : `First at ${firstTime}, then until midnight.`}
          </Text>
          <View style={styles.intervalGrid}>
            {QUICK_NOTE_REMINDER_MINUTES.map((minutes) => {
              const selected = draft === minutes;
              return (
                <View key={minutes} style={styles.intervalCell}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setDraft(minutes)}
                    style={({ pressed }) => [
                      styles.intervalButton,
                      selected && styles.intervalButtonSelected,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.intervalLabel, selected && styles.rowLabelSelected]}>
                      {formatReminderInterval(minutes)}
                    </Text>
                  </Pressable>
                </View>
              );
            })}
          </View>
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              onPress={note.remindEvery ? () => onConfirm(0) : onClose}
              style={({ pressed }) => [styles.actionButton, styles.actionButtonSecondary, pressed && styles.actionPressed]}
            >
              <Text style={[styles.actionTextSecondary, note.remindEvery ? styles.stopText : null]}>
                {note.remindEvery ? 'Stop reminding' : 'Cancel'}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => onConfirm(draft)}
              style={({ pressed }) => [styles.actionButton, styles.actionButtonPrimary, pressed && styles.actionPressed]}
            >
              <Text style={styles.actionTextPrimary}>Remind me</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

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
  intervalGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  intervalCell: {
    padding: 4,
    width: '33.33%',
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
    borderColor: THEME_ACCENT,
  },
  pressed: {
    opacity: 0.76,
  },
  actionPressed: {
    opacity: 0.82,
    transform: [{ scale: 0.98 }],
  },
  rowLabelSelected: {
    color: THEME_ACCENT,
    fontWeight: FONT_SEMIBOLD,
  },
  intervalLabel: {
    color: THEME_TEXT,
    fontFamily: APP_FONT_FAMILY,
    fontSize: 14.5,
    fontWeight: FONT_MEDIUM,
    includeFontPadding: false,
  },
  stopText: {
    color: THEME_DANGER,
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
    backgroundColor: THEME_ACCENT,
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
