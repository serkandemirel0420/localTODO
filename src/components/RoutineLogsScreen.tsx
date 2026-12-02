import { Ionicons } from '@expo/vector-icons';
import React, { useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, SafeAreaView, StatusBar, Keyboard, View } from 'react-native';
import { formatHabitIntervalLabel, decodeTodoReminder } from '../reminders';
import { normalizeRoutineLogs, type RoutineLog } from '../routineLogs';
import { FlatList, GestureHandlerRootView, Swipeable, TouchableOpacity as GestureTouchableOpacity } from 'react-native-gesture-handler';
import {
  APP_FONT_FAMILY,
  FONT_MEDIUM,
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
} from '../theme';
import type { Todo } from '../todos';
import { useRememberedScroll } from '../useRememberedScroll';

function RoutineLogRow({ log, disabled, onDelete, onEdit }: {
  log: RoutineLog; disabled: boolean; onDelete: (id: string) => void; onEdit: (log: RoutineLog) => void;
}) {
  const [rowHeight, setRowHeight] = useState(80);
  const swipe = useRef<Swipeable>(null);
  return (
    <Swipeable ref={swipe} enabled={!disabled} containerStyle={styles.swipeShell}
      overshootRight={false} rightThreshold={40}
      renderRightActions={() => (
        <View style={[styles.deleteSlot, { height: rowHeight }]}>
          <GestureTouchableOpacity accessibilityRole="button" accessibilityLabel={`Delete log: ${log.text}`}
            containerStyle={styles.deleteTouchContainer} style={styles.deleteAction}
            onPress={() => onDelete(log.id)}>
            <Ionicons name="trash-outline" color="#FFF" size={22} />
            <Text style={styles.deleteLabel}>Delete</Text>
          </GestureTouchableOpacity>
        </View>
      )}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Edit log: ${log.text}`}
        accessibilityHint="Opens this note for editing" disabled={disabled}
        onPress={() => { swipe.current?.close(); onEdit(log); }}
        style={({ pressed }) => [styles.entry, pressed && styles.entryPressed]}
        onLayout={event => setRowHeight(Math.max(80, Math.ceil(event.nativeEvent.layout.height)))}>
        <View style={styles.entryHeader}>
          <Text style={[styles.date, styles.entryDate]}>
            {new Date(log.createdAt).toLocaleString(undefined, {
              month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit',
            })}
          </Text>
          <Ionicons name="create-outline" color="#8E8E93" size={18} />
        </View>
        <Text style={styles.note}>{log.text}</Text>
      </Pressable>
    </Swipeable>
  );
}

export function RoutineLogsScreen({ todo, onClose, onEdit, onAdd, onDelete, onEditLog, onUndo, undoLabel, initiallyComposing, reachSpace }: {
  reachSpace: number; initiallyComposing: boolean; todo: Todo; onClose: () => void; onEdit: () => void;
  onAdd: (text: string) => Promise<void>;
  onDelete: (logId: string) => Promise<void>;
  onEditLog: (logId: string, text: string) => Promise<void>;
  onUndo: () => void;
  undoLabel: string | null;
}) {
  const [draft, setDraft] = useState('');
  const [composing, setComposing] = useState(initiallyComposing);
  const [editingLog, setEditingLog] = useState<RoutineLog | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const savingRef = useRef(false);
  const input = useRef<TextInput>(null);
  const list = useRef<FlatList<RoutineLog>>(null);
  const scrollMemory = useRememberedScroll(`routine-logs:${todo.id}`, list);
  const logs = React.useMemo(() => normalizeRoutineLogs(todo.routineLogs), [todo.routineLogs]);
  const interval = decodeTodoReminder(todo.filters.reminder).habitHours;
  const saveLog = async () => {
    if (!draft.trim() || savingRef.current) return;
    savingRef.current = true;
    setSaving(true); setError('');
    try {
      if (editingLog) await onEditLog(editingLog.id, draft.trim());
      else await onAdd(draft.trim());
      setDraft(''); setComposing(false); setEditingLog(null); Keyboard.dismiss();
      if (!editingLog) list.current?.scrollToOffset({ offset: reachSpace, animated: true });
    }
    catch { setError('Could not save. Your entry is still here. Try again.'); }
    finally { savingRef.current = false; setSaving(false); }
  };
  const deleteLog = async (logId: string) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError('');
    try { await onDelete(logId); }
    catch { setError('Could not delete this log. Try again.'); }
    finally { savingRef.current = false; setSaving(false); }
  };
  const close = () => { if (!savingRef.current) onClose(); };
  const startLog = () => {
    setEditingLog(null);
    setError('');
    setComposing(true);
    requestAnimationFrame(() => input.current?.focus());
  };
  const startEditLog = (log: RoutineLog) => {
    if (savingRef.current || composing) return;
    setEditingLog(log);
    setDraft(log.text);
    setError('');
    setComposing(true);
    requestAnimationFrame(() => input.current?.focus());
  };
  const saveDisabled = saving || !draft.trim() || Boolean(editingLog && draft.trim() === editingLog.text);

  return (
    <Modal animationType="slide" presentationStyle="fullScreen" statusBarTranslucent={Platform.OS === 'android'} visible onRequestClose={close}>
      <GestureHandlerRootView style={styles.gestureRoot}>
      <SafeAreaView style={styles.root}>
        <StatusBar barStyle="dark-content" />
        <View style={styles.navigation}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back to routines"
            disabled={saving} onPress={close} style={styles.icon}>
            <Ionicons name="arrow-back" size={23} color="#252934" />
          </Pressable>
          <Text style={styles.navigationTitle}>Routine logs</Text>
          {undoLabel ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`Undo ${undoLabel}`}
              accessibilityHint="Reverses the latest recorded change"
              disabled={saving || composing} onPress={() => { if (!savingRef.current) { setError(''); onUndo(); } }}
              style={[styles.icon, styles.undo, (saving || composing) && { opacity: 0.4 }]}>
              <Ionicons name="arrow-undo" size={22} color="#4C78FF" />
            </Pressable>
          ) : null}
        </View>
        <KeyboardAvoidingView style={styles.body}
          keyboardVerticalOffset={Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) + 8 : 0}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <FlatList
            ref={list}
            {...scrollMemory}
            scrollEventThrottle={16}
            style={styles.body}
            removeClippedSubviews={false}
            showsVerticalScrollIndicator
            initialNumToRender={20}
            data={logs}
            keyExtractor={entry => entry.id}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={styles.listContent}
            ListHeaderComponent={
              <View>
                <View pointerEvents="none" style={{ height: reachSpace }} />
                <View style={styles.header}>
                  <View style={styles.titleStack}>
                    <Text style={styles.title}>{todo.text}</Text>
                    {todo.content.trim() ? <Text style={styles.routineContent}>{todo.content.trim()}</Text> : null}
                    <Text style={styles.secondary}>
                      {interval ? formatHabitIntervalLabel(interval) : 'Routine'} · {logs.length} {logs.length === 1 ? 'entry' : 'entries'}
                    </Text>
                  </View>
                </View>
                <Pressable accessibilityRole="button" disabled={saving || composing} onPress={onEdit} style={styles.edit}>
                  <Ionicons name="options-outline" color="#8E8E93" size={17} />
                  <Text style={styles.editText}>Edit routine</Text>
                </Pressable>
                <View style={styles.historyHeader}>
                  <Text style={styles.historyTitle}>Logs</Text>
                  <Text style={styles.secondary}>Newest first</Text>
                </View>
                {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
              </View>
            }
            ListEmptyComponent={
              <View style={styles.empty}>
                <Text style={styles.secondary}>No logs yet. Tap + to add your first note.</Text>
              </View>
            }
            ListFooterComponent={logs.length ? <Text style={styles.endOfLogs}>All {logs.length} {logs.length === 1 ? 'log' : 'logs'}</Text> : null}
            renderItem={({ item }) => (
              <RoutineLogRow log={item} disabled={saving || composing} onDelete={deleteLog} onEdit={startEditLog} />
            )}
          />
          {composing ? (
            <View style={styles.composer}>
              {editingLog ? <Text style={styles.composerTitle}>Edit log</Text> : null}
              <TextInput ref={input} autoFocus multiline editable={!saving}
                placeholder="Add a note about this routine…" value={draft} onChangeText={setDraft}
                style={styles.input} accessibilityLabel="Routine log note" />
              <View style={styles.composerActions}>
                <Pressable accessibilityRole="button" disabled={saving}
                  onPress={() => { setComposing(false); if (editingLog) setDraft(''); setEditingLog(null); setError(''); Keyboard.dismiss(); }} style={styles.cancel}>
                  <Text style={styles.secondary}>Cancel</Text>
                </Pressable>
                <Pressable accessibilityRole="button" disabled={saveDisabled} onPress={saveLog}
                  style={[styles.save, saveDisabled && { opacity: 0.4 }]}>
                  <Ionicons name={editingLog ? 'checkmark' : 'add'} color="white" size={18} />
                  <Text style={styles.saveText}>{saving ? 'Saving…' : editingLog ? 'Save changes' : 'Add log'}</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.addBar}>
              <Pressable accessibilityRole="button" accessibilityLabel="Add routine log"
                style={styles.plus} onPress={startLog}>
                <Ionicons name="add" size={28} color="#FFFFFF" />
              </Pressable>
            </View>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
      </GestureHandlerRootView>
    </Modal>
  );
}
const styles = StyleSheet.create({
  gestureRoot: { flex: 1 },
  root: { flex: 1, backgroundColor: THEME_BG, paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) + 8 : 0 },
  navigation: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  navigationTitle: { flex: 1, fontFamily: APP_FONT_FAMILY, fontSize: 17, fontWeight: FONT_SEMIBOLD, color: THEME_TEXT, includeFontPadding: false },
  undo: { borderRadius: 19, backgroundColor: THEME_ACCENT_SOFT },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1 },
  listContent: { width: '100%', maxWidth: 680, alignSelf: 'center', paddingHorizontal: 18, paddingBottom: 108 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  titleStack: { flex: 1 },
  title: { fontFamily: APP_FONT_FAMILY, fontSize: 22, fontWeight: FONT_SEMIBOLD, color: THEME_TEXT, marginBottom: 6, letterSpacing: -0.2 },
  routineContent: { fontFamily: APP_FONT_FAMILY, fontSize: 15.5, lineHeight: 23, color: THEME_TEXT_BODY, marginBottom: 8 },
  secondary: { fontFamily: APP_FONT_FAMILY, fontSize: 13, color: THEME_TEXT_SECONDARY, lineHeight: 19 },
  addBar: { position: 'absolute', right: 20, bottom: 22 },
  plus: { width: 54, height: 54, borderRadius: 27, backgroundColor: THEME_ACCENT, alignItems: 'center', justifyContent: 'center', shadowColor: THEME_ACCENT, shadowOpacity: 0.28, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 6 },
  edit: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 10, paddingHorizontal: 12, marginTop: 8, borderRadius: RADIUS_MD, backgroundColor: THEME_CARD, borderWidth: StyleSheet.hairlineWidth, borderColor: THEME_BORDER },
  editText: { fontFamily: APP_FONT_FAMILY, fontSize: 13, fontWeight: FONT_MEDIUM, color: THEME_TEXT_SECONDARY, includeFontPadding: false },
  composer: { backgroundColor: THEME_CARD, borderRadius: RADIUS_LG, padding: 16, marginHorizontal: 18, marginTop: 10, marginBottom: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: THEME_BORDER, shadowColor: '#0F172A', shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  composerTitle: { fontFamily: APP_FONT_FAMILY, fontSize: 14, fontWeight: FONT_SEMIBOLD, color: THEME_TEXT, marginBottom: 8 },
  input: { fontFamily: APP_FONT_FAMILY, fontSize: 15.5, lineHeight: 23, minHeight: 64, maxHeight: 120, color: THEME_TEXT, textAlignVertical: 'top' },
  composerActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 12, marginTop: 14 },
  cancel: { paddingHorizontal: 14, paddingVertical: 10 },
  save: { flexDirection: 'row', gap: 6, alignItems: 'center', backgroundColor: THEME_ACCENT, paddingHorizontal: 16, paddingVertical: 11, borderRadius: RADIUS_MD },
  saveText: { fontFamily: APP_FONT_FAMILY, color: '#FFF', fontSize: 14, fontWeight: FONT_SEMIBOLD, includeFontPadding: false },
  error: { fontFamily: APP_FONT_FAMILY, color: THEME_DANGER, fontSize: 13 },
  historyHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 22, marginBottom: 10 },
  historyTitle: { fontFamily: APP_FONT_FAMILY, fontSize: 16, fontWeight: FONT_SEMIBOLD, color: THEME_TEXT, includeFontPadding: false },
  swipeShell: { marginBottom: 8, borderRadius: RADIUS_LG, overflow: 'hidden' },
  deleteSlot: { width: 74 },
  deleteTouchContainer: { flex: 1, width: '100%' },
  deleteAction: { flex: 1, height: '100%', width: '100%', backgroundColor: THEME_DANGER, alignItems: 'center', justifyContent: 'center', gap: 4 },
  deleteLabel: { fontFamily: APP_FONT_FAMILY, color: '#FFF', fontSize: 12, fontWeight: FONT_MEDIUM },
  entry: { minHeight: 72, backgroundColor: THEME_CARD, borderRadius: RADIUS_LG, borderWidth: StyleSheet.hairlineWidth, borderColor: THEME_BORDER, paddingHorizontal: 16, paddingVertical: 14 },
  entryPressed: { backgroundColor: THEME_ACCENT_SOFT },
  entryHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  entryDate: { flex: 1, marginBottom: 0 },
  date: { fontFamily: APP_FONT_FAMILY, fontSize: 12, fontWeight: FONT_MEDIUM, color: THEME_TEXT_SECONDARY, marginBottom: 6 },
  note: { fontFamily: APP_FONT_FAMILY, fontSize: 15, lineHeight: 22, color: THEME_TEXT },
  endOfLogs: { fontFamily: APP_FONT_FAMILY, textAlign: 'center', color: THEME_TEXT_SECONDARY, fontSize: 12, paddingTop: 20 },
  empty: { paddingVertical: 24 },
});
