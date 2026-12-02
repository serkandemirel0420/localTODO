import React, { createContext, useContext, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, Platform, Pressable, SafeAreaView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BiometricLockController, type LockState } from '../biometricLockController';
import { biometricLockServices, desktopBiometrics } from '../biometricLock';
import {
  APP_FONT_FAMILY,
  FONT_MEDIUM,
  FONT_REGULAR,
  FONT_SEMIBOLD,
  RADIUS_LG,
  RADIUS_MD,
  RADIUS_PILL,
  THEME_ACCENT,
  THEME_ACCENT_SOFT,
  THEME_BG,
  THEME_BORDER,
  THEME_CARD,
  THEME_DANGER_TEXT,
  THEME_SURFACE_SUBTLE,
  THEME_TEXT,
  THEME_TEXT_SECONDARY,
} from '../theme';

const LockContext = createContext<{ state: LockState; controller: BiometricLockController } | null>(null);

export function BiometricLockProvider({ children }: { children: React.ReactNode }) {
  const [controller] = useState(() => new BiometricLockController(biometricLockServices));
  const [state, setState] = useState(controller.state);
  useEffect(() => {
    const unsubscribe = controller.subscribe(setState);
    controller.setActivity(AppState.currentState ?? 'active');
    void controller.load();
    const subscription = Platform.OS !== 'web'
      ? AppState.addEventListener('change', (next) => controller.setActivity(next)) : null;
    const bridge = desktopBiometrics();
    const unsubscribeDesktop = bridge?.onActivity((next) => controller.setActivity(next));
    const onVisibility = () => controller.setActivity(document.hidden ? 'background' : 'active');
    if (Platform.OS === 'web' && !bridge) document.addEventListener('visibilitychange', onVisibility);
    return () => {
      unsubscribe();
      subscription?.remove();
      unsubscribeDesktop?.();
      if (Platform.OS === 'web' && !bridge) document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [controller]);

  return <LockContext.Provider value={{ state, controller }}>{children}</LockContext.Provider>;
}

export function useBiometricLock() {
  const lock = useContext(LockContext);
  if (!lock) throw new Error('Missing biometric lock provider');
  return lock;
}

export function BiometricLockScreen() {
  const { state, controller } = useBiometricLock();
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, []);
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.content}>
        <View style={styles.lockIconWrap}>
          <Ionicons name="lock-closed-outline" size={32} color={THEME_ACCENT} />
        </View>
        <Text style={styles.title}>{state.ready ? 'Local Todo is locked' : 'Local Todo'}</Text>
        <Text style={styles.subtitle}>{state.ready ? 'Unlock with your fingerprint or face.' : 'Checking app lock…'}</Text>
        {state.message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{state.message}</Text> : null}
        <Pressable accessibilityRole="button" accessibilityLabel="Unlock Local Todo"
          disabled={state.busy} style={[styles.button, state.busy && styles.disabled]}
          onPress={() => { void (state.ready ? controller.unlock() : controller.load()); }}>
          {state.busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.buttonText}>{state.ready ? 'Unlock' : 'Retry'}</Text>}
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

export function BiometricLockSetting() {
  const { state, controller } = useBiometricLock();
  const [minutes, setMinutes] = useState(String(state.graceMinutes));
  useEffect(() => setMinutes(String(state.graceMinutes)), [state.graceMinutes]);
  return (
    <View style={styles.setting}>
      <View style={styles.row}>
        <View style={styles.settingText}>
          <Text style={styles.settingTitle}>Fingerprint / Face lock</Text>
          <Text style={styles.settingSubtitle}>Require unlocking when opening the app.</Text>
        </View>
        <Pressable accessibilityRole="switch" accessibilityLabel="Fingerprint / Face lock"
          accessibilityState={{ checked: state.enabled, disabled: state.busy }}
          disabled={state.busy} onPress={() => { void controller.toggle(); }}
          style={[styles.toggle, state.enabled && styles.toggleEnabled, state.busy && styles.disabled]}>
          <Text style={[styles.toggleText, state.enabled && styles.toggleTextEnabled]}>
            {state.busy ? '…' : state.enabled ? 'On' : 'Off'}
          </Text>
        </Pressable>
      </View>
      <Text style={styles.settingSubtitle}>
        {Platform.OS === 'web'
          ? desktopBiometrics() ? 'Uses Touch ID on supported Macs.' : 'Available in the phone app and on Macs with Touch ID.'
          : 'Your device chooses which enrolled biometric to use. To use face without fingerprint, change the biometric settings on your device. Device passcode is also available.'}
      </Text>
      {state.enabled ? <View style={styles.row}>
        <View style={styles.settingText}>
          <Text style={styles.settingTitle}>Lock delay</Text>
          <Text style={styles.settingSubtitle}>Minutes away before unlocking is required (0–1440). A fresh app launch always requires unlocking.</Text>
        </View>
        <TextInput accessibilityLabel="Lock delay in minutes" keyboardType="number-pad" value={minutes}
          onChangeText={setMinutes} onBlur={() => {
            const value = minutes.trim();
            if (!/^\d+$/.test(value) || Number(value) > 1440) setMinutes(String(state.graceMinutes));
            else void controller.setGraceMinutes(Number(value)).then((saved) => { if (!saved) setMinutes(String(state.graceMinutes)); });
          }} style={styles.minutesInput} />
      </View> : null}
      {state.message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{state.message}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: THEME_BG },
  content: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  lockIconWrap: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: THEME_ACCENT_SOFT,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  title: { fontFamily: APP_FONT_FAMILY, fontSize: 22, fontWeight: FONT_SEMIBOLD, color: THEME_TEXT, includeFontPadding: false },
  subtitle: { fontFamily: APP_FONT_FAMILY, fontSize: 14, fontWeight: FONT_REGULAR, color: THEME_TEXT_SECONDARY, textAlign: 'center', lineHeight: 20 },
  message: { fontFamily: APP_FONT_FAMILY, fontSize: 13, color: THEME_DANGER_TEXT, marginTop: 6 },
  button: { backgroundColor: THEME_ACCENT, borderRadius: RADIUS_MD, minWidth: 168, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 10, paddingHorizontal: 24 },
  buttonText: { fontFamily: APP_FONT_FAMILY, color: '#FFFFFF', fontSize: 15, fontWeight: FONT_SEMIBOLD, includeFontPadding: false },
  disabled: { opacity: 0.5 },
  setting: { backgroundColor: THEME_CARD, borderWidth: StyleSheet.hairlineWidth, borderColor: THEME_BORDER, borderRadius: RADIUS_LG, padding: 15, marginBottom: 18, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  settingText: { flex: 1 },
  settingTitle: { fontFamily: APP_FONT_FAMILY, fontSize: 15, fontWeight: FONT_SEMIBOLD, color: THEME_TEXT, marginBottom: 3, includeFontPadding: false },
  settingSubtitle: { fontFamily: APP_FONT_FAMILY, fontSize: 13, fontWeight: FONT_REGULAR, color: THEME_TEXT_SECONDARY, lineHeight: 18 },
  toggle: { borderRadius: RADIUS_PILL, minWidth: 54, minHeight: 32, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: THEME_SURFACE_SUBTLE },
  toggleEnabled: { backgroundColor: THEME_ACCENT_SOFT },
  toggleText: { fontFamily: APP_FONT_FAMILY, fontSize: 12, fontWeight: FONT_SEMIBOLD, color: THEME_TEXT_SECONDARY, includeFontPadding: false },
  toggleTextEnabled: { color: THEME_ACCENT },
  minutesInput: { fontFamily: APP_FONT_FAMILY, borderWidth: StyleSheet.hairlineWidth, borderColor: THEME_BORDER, backgroundColor: THEME_BG, borderRadius: RADIUS_MD, minWidth: 64, minHeight: 40, paddingHorizontal: 10, paddingVertical: 6, color: THEME_TEXT, fontSize: 14, fontWeight: FONT_MEDIUM, textAlign: 'center' },
});
