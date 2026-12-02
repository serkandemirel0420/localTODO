import * as Font from 'expo-font';
import { Platform } from 'react-native';

export const APP_FONT_FAMILY = Platform.select({
  android: 'PlusJakartaSans',
  ios: 'Plus Jakarta Sans',
  default: 'PlusJakartaSans, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
}) as string;

let fontsLoadedPromise: Promise<void> | null = null;

export function ensureAppFontsLoaded(): Promise<void> {
  if (Platform.OS === 'android') {
    return Promise.resolve();
  }
  if (!fontsLoadedPromise) {
    fontsLoadedPromise = Font.loadAsync({
      'PlusJakartaSans-Regular': require('../assets/fonts/PlusJakartaSans-Regular.ttf'),
      'PlusJakartaSans-Medium': require('../assets/fonts/PlusJakartaSans-Medium.ttf'),
      'PlusJakartaSans-SemiBold': require('../assets/fonts/PlusJakartaSans-SemiBold.ttf'),
      'PlusJakartaSans-Bold': require('../assets/fonts/PlusJakartaSans-Bold.ttf'),
    }).catch(() => {});
  }
  return fontsLoadedPromise;
}

export const FONT_REGULAR = '400' as const;
export const FONT_MEDIUM = '500' as const;
export const FONT_SEMIBOLD = '600' as const;
export const FONT_BOLD = '700' as const;

export const THEME_BG = '#F5F7FA';
export const THEME_CARD = '#FFFFFF';
export const THEME_SURFACE_SUBTLE = '#EEF2F7';
export const THEME_SURFACE_MUTED = '#F8FAFC';

export const THEME_TEXT = '#141821';
export const THEME_TEXT_BODY = '#2C3444';
export const THEME_TEXT_SECONDARY = '#647084';
export const THEME_TEXT_TERTIARY = '#94A0B4';

export const THEME_BORDER = '#E5EAF2';
export const THEME_DIVIDER = '#EDF1F7';

export const THEME_ACCENT = '#3B6EF6';
export const THEME_ACCENT_SOFT = '#EAF0FF';
export const THEME_ACCENT_BORDER = '#C9DAFF';

export const THEME_DANGER = '#DC3E38';
export const THEME_DANGER_TEXT = '#B42318';
export const THEME_DANGER_SOFT = '#FDECEC';
export const THEME_DANGER_BORDER = '#F7C9C6';

export const THEME_SUCCESS = '#1E8E5A';
export const THEME_SUCCESS_SOFT = '#E9F7F0';
export const THEME_SUCCESS_BORDER = '#BFE8D2';

export const THEME_BACKDROP = 'rgba(15, 23, 42, 0.38)';
export const THEME_BACKDROP_LIGHT = 'rgba(15, 23, 42, 0.22)';

export const RADIUS_XS = 6;
export const RADIUS_SM = 8;
export const RADIUS_MD = 12;
export const RADIUS_LG = 14;
export const RADIUS_XL = 20;
export const RADIUS_SHEET = 24;
export const RADIUS_PILL = 999;
