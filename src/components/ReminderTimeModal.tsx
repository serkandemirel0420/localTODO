import React, {
  forwardRef,
  memo,
  useCallback,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  DEFAULT_REMINDER_TIME,
  type ReminderTime,
} from '../reminders';
import {
  APP_FONT_FAMILY,
  FONT_SEMIBOLD,
  RADIUS_MD,
  RADIUS_XL,
  THEME_ACCENT,
  THEME_BACKDROP,
  THEME_BORDER,
  THEME_CARD,
  THEME_SURFACE_SUBTLE,
  THEME_TEXT,
} from '../theme';
import { InlineTimePicker } from './InlineTimePicker';

const ACCENT = THEME_ACCENT;

export type ReminderTimeModalSource = 'create' | 'activeTodo';

export type ReminderTimeModalHandle = {
  close: () => void;
  open: (params: {
    source: ReminderTimeModalSource;
    value: ReminderTime | null;
  }) => void;
};

type ReminderTimeModalProps = {
  onClose?: (source: ReminderTimeModalSource) => void;
  onConfirm: (source: ReminderTimeModalSource, time: ReminderTime) => void;
};

function ReminderTimeModalHost({
  onClose,
  onConfirm,
}: ReminderTimeModalProps, ref: React.ForwardedRef<ReminderTimeModalHandle>) {
  const sourceRef = useRef<ReminderTimeModalSource>('create');
  const visibleRef = useRef(false);
  const [visible, setVisible] = useState(false);
  const [draft, setDraft] = useState<ReminderTime>(DEFAULT_REMINDER_TIME);

  const close = useCallback(() => {
    if (!visibleRef.current) {
      return;
    }

    visibleRef.current = false;
    setVisible(false);
    onClose?.(sourceRef.current);
  }, [onClose]);

  const open = useCallback((params: {
    source: ReminderTimeModalSource;
    value: ReminderTime | null;
  }) => {
    sourceRef.current = params.source;
    visibleRef.current = true;
    setDraft(params.value ?? DEFAULT_REMINDER_TIME);
    setVisible(true);
  }, []);

  useImperativeHandle(ref, () => ({
    close,
    open,
  }), [close, open]);

  const handleConfirm = useCallback(() => {
    onConfirm(sourceRef.current, draft);
    close();
  }, [close, draft, onConfirm]);

  if (!visible) {
    return null;
  }

  return (
    <Modal
      animationType="none"
      hardwareAccelerated
      onRequestClose={close}
      transparent
      visible={visible}
    >
      <View style={styles.root}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss reminder"
          onPress={close}
          style={styles.backdrop}
        />
        <View style={styles.card}>
          <Text style={styles.title}>Reminder</Text>
          <InlineTimePicker
            onChange={setDraft}
            value={draft}
          />
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              onPress={close}
              style={({ pressed }) => [styles.actionButton, styles.actionButtonSecondary, pressed && styles.pressed]}
            >
              <Text style={styles.actionTextSecondary}>Cancel</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={handleConfirm}
              style={({ pressed }) => [styles.actionButton, styles.actionButtonPrimary, pressed && styles.pressed]}
            >
              <Text style={styles.actionTextPrimary}>Save</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export const ReminderTimeModal = memo(forwardRef(ReminderTimeModalHost));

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
    paddingBottom: 2,
    paddingHorizontal: 20,
  },
  pressed: {
    opacity: 0.82,
    transform: [{ scale: 0.98 }],
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    paddingBottom: 18,
    paddingHorizontal: 18,
    paddingTop: 10,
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
