import { Ionicons } from '@expo/vector-icons';
import React, { useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';

import { quickNotes, type QuickNote } from '../quickNotes';
import {
  APP_FONT_FAMILY,
  FONT_SEMIBOLD,
  THEME_ACCENT,
  THEME_ACCENT_SOFT,
  THEME_BG,
  THEME_BORDER,
  THEME_CARD,
  THEME_DANGER,
  THEME_DANGER_SOFT,
  THEME_SUCCESS,
  THEME_SUCCESS_SOFT,
  THEME_TEXT,
  THEME_TEXT_BODY,
  THEME_TEXT_TERTIARY,
} from '../theme';

/** Leaving saves the text. An emptied note keeps its old text, because deleting is a separate action. */
export function QuickNoteEditor({ note, onClose, onDelete }: {
  note: QuickNote;
  onClose: () => void;
  onDelete: (note: QuickNote) => void;
}) {
  const [points, setPoints] = useState(note.points ?? 0);
  const [text, setText] = useState(note.text);
  const [error, setError] = useState('');
  const saving = useRef(false);
  const input = useRef<TextInput>(null);
  const changed = text !== note.text;

  const changePoints = (change: number) => {
    setPoints((current) => current + change);
    quickNotes.addPoints(note.id, change).catch(() => {
      setPoints((current) => current - change);
      setError('Could not change the points. Try again.');
    });
  };

  const close = async () => {
    if (saving.current) return;
    if (!changed || !text.trim()) {
      onClose();
      return;
    }
    saving.current = true;
    try {
      await quickNotes.edit(note.id, text);
      onClose();
    } catch {
      saving.current = false;
      setError('Could not save the note. Try again.');
    }
  };

  return (
    <Modal animationType="slide" onRequestClose={close} onShow={() => input.current?.focus()} visible>
      <KeyboardAvoidingView behavior="padding" style={styles.root}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Save and go back" hitSlop={6} onPress={close} style={styles.icon}>
            <Ionicons name="arrow-back" size={23} color={THEME_TEXT} />
          </Pressable>
          <Text style={styles.heading}>Edit note</Text>
          {changed ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Undo changes"
              hitSlop={6}
              onPress={() => setText(note.text)}
              style={[styles.icon, styles.undo]}
            >
              <Ionicons name="arrow-undo" size={20} color={THEME_ACCENT} />
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" onPress={close} style={({ pressed }) => [styles.done, pressed && styles.pressed]}>
            <Text style={styles.doneText}>Done</Text>
          </Pressable>
        </View>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        <View style={styles.tools}>
          <Pressable
            accessibilityLabel="Remove a point"
            accessibilityRole="button"
            accessibilityState={{ disabled: !points }}
            disabled={!points}
            hitSlop={4}
            onPress={() => changePoints(-1)}
            style={[styles.step, !points && styles.disabled]}
          >
            <Ionicons name="remove" size={20} color={THEME_SUCCESS} />
          </Pressable>
          <Text style={styles.points}>{`${points} ${points === 1 ? 'point' : 'points'}`}</Text>
          <Pressable accessibilityLabel="Add a point" accessibilityRole="button" hitSlop={4} onPress={() => changePoints(1)} style={styles.step}>
            <Ionicons name="add" size={20} color={THEME_SUCCESS} />
          </Pressable>
          <View style={styles.spacer} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Delete note"
            hitSlop={4}
            onPress={() => { if (!saving.current) onDelete({ ...note, points }); }}
            style={styles.delete}
          >
            <Ionicons name="trash-outline" size={18} color={THEME_DANGER} />
            <Text style={styles.deleteText}>Delete</Text>
          </Pressable>
        </View>
        <TextInput
          ref={input}
          accessibilityLabel="Note text"
          multiline
          onChangeText={setText}
          placeholder="Write something"
          placeholderTextColor={THEME_TEXT_TERTIARY}
          style={styles.input}
          textAlignVertical="top"
          value={text}
        />
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: THEME_BG, paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) : 0 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, gap: 12 },
  icon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: THEME_CARD, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: THEME_BORDER },
  undo: { backgroundColor: THEME_ACCENT_SOFT, borderWidth: 0 },
  heading: { flex: 1, fontFamily: APP_FONT_FAMILY, fontSize: 21, fontWeight: FONT_SEMIBOLD, color: THEME_TEXT, includeFontPadding: false, letterSpacing: -0.2 },
  done: { height: 40, justifyContent: 'center', paddingHorizontal: 18, borderRadius: 20, backgroundColor: THEME_ACCENT },
  doneText: { fontFamily: APP_FONT_FAMILY, color: '#FFFFFF', fontSize: 14.5, fontWeight: FONT_SEMIBOLD, includeFontPadding: false },
  pressed: { opacity: 0.8 },
  tools: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
  step: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19, backgroundColor: THEME_SUCCESS_SOFT },
  disabled: { opacity: 0.4 },
  points: { minWidth: 64, textAlign: 'center', fontFamily: APP_FONT_FAMILY, color: THEME_TEXT, fontSize: 14.5, fontWeight: FONT_SEMIBOLD, includeFontPadding: false },
  spacer: { flex: 1 },
  delete: { height: 38, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, borderRadius: 19, backgroundColor: THEME_DANGER_SOFT },
  deleteText: { fontFamily: APP_FONT_FAMILY, color: THEME_DANGER, fontSize: 14, fontWeight: FONT_SEMIBOLD, includeFontPadding: false },
  input: { flex: 1, fontFamily: APP_FONT_FAMILY, color: THEME_TEXT_BODY, fontSize: 17, lineHeight: 26, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24 },
  error: { fontFamily: APP_FONT_FAMILY, color: THEME_DANGER, textAlign: 'center', fontSize: 13, paddingHorizontal: 24, paddingBottom: 10 },
});
