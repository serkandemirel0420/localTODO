import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, SafeAreaView, Share, StatusBar, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { FlatList, GestureHandlerRootView, Swipeable } from 'react-native-gesture-handler';
import { triggerSubtleHaptic } from '../haptics';
import { formatReminderInterval, quickNotes, type QuickNote } from '../quickNotes';
import { arrangeQuickNotes, type QuickNoteSort } from '../quickNotesList';
import { FocusGlow } from './FocusGlow';
import { QuickNoteEditor } from './QuickNoteEditor';
import { QuickNoteReminderModal } from './QuickNoteReminderModal';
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
  THEME_SUCCESS,
  THEME_SUCCESS_SOFT,
  THEME_TEXT,
  THEME_TEXT_BODY,
  THEME_TEXT_SECONDARY,
  THEME_TEXT_TERTIARY,
} from '../theme';

const SORT_KEY = 'local-todo.quick-notes-sort.v1';
const SORTS: { id: QuickNoteSort; label: string }[] = [{ id: 'points', label: 'Points' }, { id: 'latest', label: 'Latest' }];

const SOURCES = {
  voice: { icon: 'mic-outline', label: 'Voice' },
  selection: { icon: 'text-outline', label: 'Selected text' },
  share: { icon: 'share-social-outline', label: 'Shared' },
} as const;

const formatCreatedAt = (createdAt: number) => new Date(createdAt).toLocaleString(undefined, {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
});

const formatTime = (time: number) => new Date(time).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

function QuickNoteRow({ focusedAt, note, onAddPoint, onDelete, onEdit, onRemind }: {
  /** When a notification pointed at this note. */
  focusedAt?: number;
  note: QuickNote;
  onAddPoint: () => void;
  onDelete: () => void;
  onEdit: () => void;
  onRemind: () => void;
}) {
  const swipe = useRef<Swipeable>(null);
  const points = note.points ?? 0;
  return (
    <Swipeable
      ref={swipe}
      containerStyle={styles.swipeShell}
      leftThreshold={40}
      onSwipeableOpen={(side) => { if (side === 'left') swipe.current?.close(); }}
      // Runs when the finger lifts. onSwipeableOpen waits for the row to stop moving, which feels slow.
      onSwipeableWillOpen={(side) => {
        if (side === 'left') {
          onRemind();
          return;
        }
        // Spring straight back, so the next swipe can add another point.
        requestAnimationFrame(() => swipe.current?.close());
        onAddPoint();
      }}
      overshootLeft={false}
      overshootRight={false}
      renderLeftActions={() => (
        <View style={[styles.action, styles.remindAction]}>
          <Ionicons name="alarm-outline" size={22} color={THEME_ACCENT} />
          <Text style={[styles.actionText, styles.remindText]}>Remind</Text>
        </View>
      )}
      renderRightActions={() => (
        <View style={[styles.action, styles.pointAction]}>
          <Ionicons name="star" size={22} color={THEME_SUCCESS} />
          <Text style={[styles.actionText, styles.pointText]}>+1 point</Text>
        </View>
      )}
      rightThreshold={40}
    >
      <Pressable
        accessibilityActions={[
          { name: 'point', label: 'Add a point' },
          { name: 'remind', label: 'Set reminder' },
          { name: 'delete', label: 'Delete note' },
        ]}
        onAccessibilityAction={({ nativeEvent }) => {
          if (nativeEvent.actionName === 'point') onAddPoint();
          else if (nativeEvent.actionName === 'delete') onDelete();
          else onRemind();
        }}
        accessibilityHint="Tap to edit, hold to share or copy"
        onLongPress={() => { Share.share({ message: note.text }).catch(() => undefined); }}
        onPress={onEdit}
        style={styles.card}
      >
        <Text style={styles.noteText}>{note.text}</Text>
        <View style={styles.cardFooter}>
          <Ionicons name={SOURCES[note.source].icon} size={14} color={THEME_TEXT_TERTIARY} />
          <Text style={styles.meta}>{`${SOURCES[note.source].label} · ${formatCreatedAt(note.createdAt)}`}</Text>
          {points ? (
            <View accessible accessibilityLabel={`${points} ${points === 1 ? 'point' : 'points'}`} style={styles.points}>
              <Ionicons name="star" size={12} color={THEME_SUCCESS} />
              <Text style={styles.pointsText}>{points}</Text>
            </View>
          ) : null}
        </View>
        {note.remindEvery && note.remindAt ? (
          <View style={styles.reminder}>
            <Ionicons name="alarm-outline" size={14} color={THEME_ACCENT} />
            <Text style={styles.reminderText}>
              {`Every ${formatReminderInterval(note.remindEvery)} · next ${formatTime(note.remindAt)}`}
            </Text>
          </View>
        ) : null}
        {focusedAt ? <FocusGlow key={focusedAt} radius={RADIUS_LG} /> : null}
      </Pressable>
    </Swipeable>
  );
}

export function QuickNotesScreen({ children, focus, recordDisabled, onClose, onRecord }: {
  /** The voice sheet, which must be inside this modal to appear above it. */
  children?: React.ReactNode;
  /** The note whose notification was tapped. */
  focus: { id: string; at: number } | null;
  recordDisabled: boolean;
  onClose: () => void;
  onRecord: () => void;
}) {
  const [notes, setNotes] = useState<QuickNote[] | null>(null);
  const [deleted, setDeleted] = useState<QuickNote | null>(null);
  const [editingNote, setEditingNote] = useState<QuickNote | null>(null);
  const [reminderNote, setReminderNote] = useState<QuickNote | null>(null);
  const [error, setError] = useState('');
  const [sort, setSort] = useState<QuickNoteSort>('points');
  const sorted = useMemo(() => arrangeQuickNotes(notes ?? [], sort), [notes, sort]);
  // Same reach space as the other lists: pull down to bring the top within thumb reach.
  const reachSpace = Math.round(useWindowDimensions().height * 0.42);
  const [listHeight, setListHeight] = useState(0);
  const list = useRef<FlatList<QuickNote>>(null);

  const centeredFocus = useRef(0);
  const centerFocus = () => {
    const index = focus ? sorted.findIndex((note) => note.id === focus.id) : -1;
    if (index >= 0) list.current?.scrollToIndex({ index, animated: true, viewPosition: 0.5 });
    return index >= 0;
  };
  const centerFocusRef = useRef(centerFocus);
  centerFocusRef.current = centerFocus;
  useEffect(() => {
    if (!focus || !listHeight || centeredFocus.current === focus.at) return undefined;
    // Wait for the rows to be measured.
    const timer = setTimeout(() => { if (centerFocusRef.current()) centeredFocus.current = focus.at; }, 150);
    return () => clearTimeout(timer);
  }, [focus, listHeight, notes]);

  useEffect(() => {
    AsyncStorage.getItem(SORT_KEY).then((saved) => { if (saved === 'latest') setSort(saved); }).catch(() => undefined);
  }, []);
  const chooseSort = (next: QuickNoteSort) => {
    setSort(next);
    list.current?.scrollToOffset({ offset: reachSpace, animated: true });
    AsyncStorage.setItem(SORT_KEY, next).catch(() => undefined);
  };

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

  const addPoint = (note: QuickNote) => {
    triggerSubtleHaptic();
    quickNotes.addPoints(note.id, 1).catch(() => setError('Could not add the point. Try again.'));
  };
  const deleteNote = (note: QuickNote) => {
    quickNotes.remove(note.id).then(() => setDeleted(note)).catch(() => setError('Could not delete the note. Try again.'));
  };
  const undoDelete = (note: QuickNote) => {
    quickNotes.restore(note).then(() => setDeleted(null)).catch(() => setError('Could not restore the note. Try again.'));
  };

  const saveReminder = (note: QuickNote, everyMinutes: number) => {
    setReminderNote(null);
    quickNotes.setReminder(note.id, everyMinutes).then(() => setError(''))
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Could not set the reminder. Try again.'));
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <GestureHandlerRootView style={styles.flex}>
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
        <View style={styles.flex} onLayout={({ nativeEvent }) => setListHeight(nativeEvent.layout.height)}>
        {notes && listHeight ? (
          <FlatList
            key={notes.length ? 'notes' : 'empty'}
            ref={list}
            contentContainerStyle={notes.length ? [
              styles.list,
              { minHeight: listHeight + reachSpace },
              // Lets the last note reach the middle too.
              focus && { paddingBottom: listHeight / 2 },
            ] : styles.emptyList}
            contentOffset={{ x: 0, y: notes.length ? reachSpace : 0 }}
            data={sorted}
            onScrollToIndexFailed={({ averageItemLength, index }) => {
              // Rows far below are not measured yet. Get close, then center.
              list.current?.scrollToOffset({ offset: reachSpace + averageItemLength * index, animated: false });
              setTimeout(() => centerFocusRef.current(), 150);
            }}
            ListHeaderComponent={notes.length ? (
              <View>
                <View pointerEvents="none" style={{ height: reachSpace }} />
                <View style={styles.sorts}>
                  {SORTS.map(({ id, label }) => (
                    <Pressable
                      key={id}
                      accessibilityLabel={`Sort by ${label.toLowerCase()}`}
                      accessibilityRole="button"
                      accessibilityState={{ selected: sort === id }}
                      onPress={() => chooseSort(id)}
                      style={[styles.sort, sort === id && styles.sortSelected]}
                    >
                      <Text style={[styles.sortText, sort === id && styles.sortTextSelected]}>{label}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}
            keyExtractor={(note) => note.id}
            ListEmptyComponent={(
              <View style={styles.empty}>
                <Ionicons name="document-text-outline" size={46} color={THEME_TEXT_TERTIARY} />
                <Text style={styles.emptyTitle}>Nothing here yet</Text>
                <Text style={styles.emptyText}>
                  Tap the microphone and speak, or select text in any app and choose “Local to do” in the menu or under Share.
                </Text>
              </View>
            )}
            ListFooterComponent={notes.length ? <Text style={styles.hint}>Swipe left to add a point, right to remind. Tap to edit or delete, hold to share.</Text> : null}
            renderItem={({ item }) => (
              <QuickNoteRow
                focusedAt={focus?.id === item.id ? focus.at : undefined}
                note={item}
                onAddPoint={() => addPoint(item)}
                onDelete={() => deleteNote(item)}
                onEdit={() => setEditingNote(item)}
                onRemind={() => setReminderNote(item)}
              />
            )}
            style={styles.flex}
          />
        ) : <View style={styles.flex}>{error ? null : <ActivityIndicator color={THEME_ACCENT} style={styles.flex} />}</View>}
        </View>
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
        {editingNote ? (
          <QuickNoteEditor
            note={editingNote}
            onClose={() => setEditingNote(null)}
            onDelete={(note) => { setEditingNote(null); deleteNote(note); }}
          />
        ) : null}
        {reminderNote ? (
          <QuickNoteReminderModal
            note={reminderNote}
            onClose={() => setReminderNote(null)}
            onConfirm={(everyMinutes) => saveReminder(reminderNote, everyMinutes)}
          />
        ) : null}
      </SafeAreaView>
      </GestureHandlerRootView>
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
  sorts: { flexDirection: 'row', backgroundColor: THEME_BORDER, borderRadius: RADIUS_MD, padding: 3 },
  sort: { flex: 1, minHeight: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 9 },
  sortSelected: { backgroundColor: THEME_CARD, elevation: 1 },
  sortText: { fontFamily: APP_FONT_FAMILY, color: THEME_TEXT_SECONDARY, fontSize: 14, fontWeight: FONT_SEMIBOLD, includeFontPadding: false },
  sortTextSelected: { color: THEME_ACCENT },
  list: { paddingHorizontal: 16, paddingBottom: 16, gap: 10 },
  card: { backgroundColor: THEME_CARD, borderRadius: RADIUS_LG, borderWidth: StyleSheet.hairlineWidth, borderColor: THEME_BORDER, paddingHorizontal: 15, paddingTop: 14, paddingBottom: 10 },
  noteText: { fontFamily: APP_FONT_FAMILY, color: THEME_TEXT_BODY, fontSize: 15.5, lineHeight: 23 },
  cardFooter: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 8 },
  meta: { flex: 1, fontFamily: APP_FONT_FAMILY, color: THEME_TEXT_TERTIARY, fontSize: 12, includeFontPadding: false },
  reminder: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 7 },
  reminderText: { fontFamily: APP_FONT_FAMILY, color: THEME_ACCENT, fontSize: 12.5, fontWeight: FONT_SEMIBOLD, includeFontPadding: false },
  swipeShell: { borderRadius: RADIUS_LG, overflow: 'hidden' },
  action: { width: 88, height: '100%', alignItems: 'center', justifyContent: 'center', gap: 4 },
  pointAction: { backgroundColor: THEME_SUCCESS_SOFT },
  pointText: { color: THEME_SUCCESS },
  points: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: THEME_SUCCESS_SOFT, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  pointsText: { fontFamily: APP_FONT_FAMILY, color: THEME_SUCCESS, fontSize: 12.5, fontWeight: FONT_SEMIBOLD, includeFontPadding: false },
  remindAction: { backgroundColor: THEME_ACCENT_SOFT },
  actionText: { fontFamily: APP_FONT_FAMILY, color: '#FFFFFF', fontSize: 12, fontWeight: FONT_SEMIBOLD, includeFontPadding: false },
  remindText: { color: THEME_ACCENT },
  hint: { fontFamily: APP_FONT_FAMILY, color: THEME_TEXT_TERTIARY, fontSize: 12, textAlign: 'center', marginTop: 6 },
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
