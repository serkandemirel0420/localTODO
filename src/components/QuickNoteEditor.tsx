import { Ionicons } from '@expo/vector-icons';
import React, { useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';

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
  // Pull down to bring the text within thumb reach. Smaller than on lists, so a line stays visible above the keyboard.
  const windowHeight = useWindowDimensions().height;
  const reachSpace = Math.round(windowHeight * 0.36);
  const [initialOffset] = useState({ x: 0, y: reachSpace });
  const [viewportHeight, setViewportHeight] = useState(windowHeight);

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
        </View>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        <View style={styles.body} onLayout={({ nativeEvent }) => setViewportHeight(nativeEvent.layout.height)}>
          <ScrollView
            contentOffset={initialOffset}
            keyboardShouldPersistTaps="always"
            overScrollMode="never"
          >
            <View pointerEvents="none" style={{ height: reachSpace }} />
            <TextInput
              ref={input}
              accessibilityLabel="Note text"
              multiline
              onChangeText={setText}
              placeholder="Write something"
              placeholderTextColor={THEME_TEXT_TERTIARY}
              scrollEnabled={false}
              style={[styles.input, { minHeight: viewportHeight }]}
              textAlignVertical="top"
              value={text}
            />
          </ScrollView>
        </View>
        <View style={styles.tools}>
          <Pressable
            accessibilityLabel="Remove a point"
            accessibilityRole="button"
            accessibilityState={{ disabled: !points }}
            disabled={!points}
            hitSlop={4}
            onPress={() => changePoints(-1)}
            style={[styles.tool, styles.step, !points && styles.disabled]}
          >
            <Ionicons name="remove" size={20} color={THEME_SUCCESS} />
          </Pressable>
          <View accessible accessibilityLabel={`${points} ${points === 1 ? 'point' : 'points'}`} style={styles.points}>
            <Ionicons name="star" size={14} color={THEME_SUCCESS} />
            <Text style={styles.pointsText}>{points}</Text>
          </View>
          <Pressable accessibilityLabel="Add a point" accessibilityRole="button" hitSlop={4} onPress={() => changePoints(1)} style={[styles.tool, styles.step]}>
            <Ionicons name="add" size={20} color={THEME_SUCCESS} />
          </Pressable>
          <View style={styles.spacer} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Delete note"
            hitSlop={4}
            onPress={() => { if (!saving.current) onDelete({ ...note, points }); }}
            style={[styles.tool, styles.delete]}
          >
            <Ionicons name="trash-outline" size={19} color={THEME_DANGER} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Undo changes"
            accessibilityState={{ disabled: !changed }}
            disabled={!changed}
            hitSlop={4}
            onPress={() => setText(note.text)}
            style={[styles.tool, styles.undo, !changed && styles.disabled]}
          >
            <Ionicons name="arrow-undo" size={19} color={THEME_ACCENT} />
          </Pressable>
          <Pressable accessibilityRole="button" onPress={close} style={({ pressed }) => [styles.done, pressed && styles.pressed]}>
            <Text style={styles.doneText}>Done</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: THEME_BG, paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) : 0 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, gap: 12 },
  icon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: THEME_CARD, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: THEME_BORDER },
  heading: { flex: 1, fontFamily: APP_FONT_FAMILY, fontSize: 21, fontWeight: FONT_SEMIBOLD, color: THEME_TEXT, includeFontPadding: false, letterSpacing: -0.2 },
  doneText: { fontFamily: APP_FONT_FAMILY, color: '#FFFFFF', fontSize: 14.5, fontWeight: FONT_SEMIBOLD, includeFontPadding: false },
  pressed: { opacity: 0.8 },
  body: { flex: 1 },
  tools: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: THEME_BORDER },
  tool: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 21 },
  step: { backgroundColor: THEME_SUCCESS_SOFT },
  delete: { backgroundColor: THEME_DANGER_SOFT },
  undo: { backgroundColor: THEME_ACCENT_SOFT },
  done: { height: 42, justifyContent: 'center', paddingHorizontal: 20, borderRadius: 21, backgroundColor: THEME_ACCENT },
  disabled: { opacity: 0.4 },
  points: { minWidth: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  pointsText: { fontFamily: APP_FONT_FAMILY, color: THEME_TEXT, fontSize: 15, fontWeight: FONT_SEMIBOLD, includeFontPadding: false },
  spacer: { flex: 1 },
  input: { fontFamily: APP_FONT_FAMILY, color: THEME_TEXT_BODY, fontSize: 17, lineHeight: 26, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24 },
  error: { fontFamily: APP_FONT_FAMILY, color: THEME_DANGER, textAlign: 'center', fontSize: 13, paddingHorizontal: 24, paddingBottom: 10 },
});
