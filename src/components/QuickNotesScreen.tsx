import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Platform, Pressable, SafeAreaView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { quickNotes, type QuickNote } from '../quickNotes';
import {
  APP_FONT_FAMILY,
  FONT_SEMIBOLD,
  RADIUS_LG,
  RADIUS_MD,
  THEME_ACCENT,
  THEME_ACCENT_SOFT,
  THEME_BG,
  THEME_BORDER,
  THEME_CARD,
  THEME_DANGER,
  THEME_TEXT,
  THEME_TEXT_BODY,
  THEME_TEXT_SECONDARY,
  THEME_TEXT_TERTIARY,
} from '../theme';

const SOURCES = {
  voice: { icon: 'mic-outline', label: 'Voice' },
  selection: { icon: 'text-outline', label: 'Selected text' },
} as const;

const formatCreatedAt = (createdAt: number) => new Date(createdAt).toLocaleString(undefined, {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
});

export function QuickNotesScreen({ children, recordDisabled, onClose, onRecord }: {
  /** The voice sheet, which must be inside this modal to appear above it. */
  children?: React.ReactNode;
  recordDisabled: boolean;
  onClose: () => void;
  onRecord: () => void;
}) {
  const [notes, setNotes] = useState<QuickNote[] | null>(null);
  const [deleted, setDeleted] = useState<QuickNote | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let latest = 0;
    const load = () => {
      const request = ++latest;
      quickNotes.list().then((next) => {
        if (request !== latest) return;
        setNotes(next);
        setError('');
      }).catch(() => { if (request === latest) setError('Could not load quick notes. Close and try again.'); });
    };
    const unsubscribe = quickNotes.subscribe(load);
    load();
    return () => { latest = -1; unsubscribe(); };
  }, []);

  const deleteNote = (note: QuickNote) => {
    quickNotes.remove(note.id).then(() => setDeleted(note)).catch(() => setError('Could not delete the note. Try again.'));
  };
  const undoDelete = (note: QuickNote) => {
    quickNotes.restore(note).then(() => setDeleted(null)).catch(() => setError('Could not restore the note. Try again.'));
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.root}>
        <StatusBar barStyle="dark-content" />
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close quick notes" hitSlop={6} onPress={onClose} style={styles.icon}>
            <Ionicons name="arrow-back" size={23} color={THEME_TEXT} />
          </Pressable>
          <View style={styles.headerText}>
            <Text style={styles.eyebrow}>SAVED AS IS</Text>
            <Text style={styles.heading}>Quick notes</Text>
          </View>
          {deleted ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Undo delete" hitSlop={6} onPress={() => undoDelete(deleted)} style={styles.undo}>
              <Ionicons name="arrow-undo" size={20} color={THEME_ACCENT} />
            </Pressable>
          ) : null}
          {notes?.length ? <View style={styles.count}><Text style={styles.countText}>{notes.length}</Text></View> : null}
        </View>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        {notes ? (
          <FlatList
            contentContainerStyle={notes.length ? styles.list : styles.emptyList}
            data={notes}
            keyExtractor={(note) => note.id}
            ListEmptyComponent={(
              <View style={styles.empty}>
                <Ionicons name="document-text-outline" size={46} color={THEME_TEXT_TERTIARY} />
                <Text style={styles.emptyTitle}>Nothing here yet</Text>
                <Text style={styles.emptyText}>
                  Tap the microphone and speak, or select text in any app and choose “Local to do”.
                </Text>
              </View>
            )}
            renderItem={({ item }) => (
              <View style={styles.card}>
                <Text selectable style={styles.noteText}>{item.text}</Text>
                <View style={styles.cardFooter}>
                  <Ionicons name={SOURCES[item.source].icon} size={14} color={THEME_TEXT_TERTIARY} />
                  <Text style={styles.meta}>{`${SOURCES[item.source].label} · ${formatCreatedAt(item.createdAt)}`}</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel="Delete note" hitSlop={8} onPress={() => deleteNote(item)} style={styles.delete}>
                    <Ionicons name="trash-outline" size={18} color={THEME_TEXT_SECONDARY} />
                  </Pressable>
                </View>
              </View>
            )}
            style={styles.flex}
          />
        ) : <View style={styles.flex}>{error ? null : <ActivityIndicator color={THEME_ACCENT} style={styles.flex} />}</View>}
        <View style={styles.controls}>
          <Pressable
            accessibilityRole="button"
            accessibilityHint="Saves your exact words"
            accessibilityState={{ disabled: recordDisabled }}
            disabled={recordDisabled}
            onPress={onRecord}
            style={({ pressed }) => [styles.record, (pressed || recordDisabled) && styles.dimmed]}
          >
            <Ionicons name="mic" size={21} color="#FFFFFF" />
            <Text style={styles.recordText}>Speak</Text>
          </Pressable>
        </View>
        {children}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  root: { flex: 1, backgroundColor: THEME_BG, paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) : 0 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, gap: 12 },
  icon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: THEME_CARD, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: THEME_BORDER },
  headerText: { flex: 1 },
  eyebrow: { fontFamily: APP_FONT_FAMILY, color: THEME_TEXT_TERTIARY, fontSize: 10.5, letterSpacing: 1.1, fontWeight: FONT_SEMIBOLD, includeFontPadding: false },
  heading: { fontFamily: APP_FONT_FAMILY, fontSize: 21, fontWeight: FONT_SEMIBOLD, color: THEME_TEXT, marginTop: 1, includeFontPadding: false, letterSpacing: -0.2 },
  undo: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19, backgroundColor: THEME_ACCENT_SOFT },
  count: { backgroundColor: THEME_ACCENT_SOFT, borderRadius: RADIUS_MD, paddingHorizontal: 11, paddingVertical: 7 },
  countText: { fontFamily: APP_FONT_FAMILY, color: THEME_ACCENT, fontSize: 13, fontWeight: FONT_SEMIBOLD, includeFontPadding: false },
  list: { paddingHorizontal: 16, paddingBottom: 16, gap: 10 },
  card: { backgroundColor: THEME_CARD, borderRadius: RADIUS_LG, borderWidth: StyleSheet.hairlineWidth, borderColor: THEME_BORDER, paddingHorizontal: 15, paddingTop: 14, paddingBottom: 10 },
  noteText: { fontFamily: APP_FONT_FAMILY, color: THEME_TEXT_BODY, fontSize: 15.5, lineHeight: 23 },
  cardFooter: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 8 },
  meta: { flex: 1, fontFamily: APP_FONT_FAMILY, color: THEME_TEXT_TERTIARY, fontSize: 12, includeFontPadding: false },
  delete: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  emptyList: { flexGrow: 1, justifyContent: 'center' },
  empty: { alignItems: 'center', paddingHorizontal: 40 },
  emptyTitle: { fontFamily: APP_FONT_FAMILY, color: THEME_TEXT, fontWeight: FONT_SEMIBOLD, fontSize: 19, marginTop: 14 },
  emptyText: { fontFamily: APP_FONT_FAMILY, color: THEME_TEXT_SECONDARY, fontSize: 14.5, lineHeight: 22, textAlign: 'center', marginTop: 6 },
  controls: { alignItems: 'center', paddingTop: 10, paddingBottom: 20 },
  record: { height: 50, minWidth: 168, paddingHorizontal: 22, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: THEME_ACCENT, borderRadius: RADIUS_LG },
  recordText: { fontFamily: APP_FONT_FAMILY, color: '#FFFFFF', fontSize: 15, fontWeight: FONT_SEMIBOLD, includeFontPadding: false },
  dimmed: { opacity: 0.5 },
  error: { fontFamily: APP_FONT_FAMILY, color: THEME_DANGER, textAlign: 'center', fontSize: 13, paddingHorizontal: 24, paddingBottom: 10 },
});
