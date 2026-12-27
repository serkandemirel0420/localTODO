import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';

import { THEME_ACCENT } from '../theme';

/** Glows twice around a card, then fades. Put it last inside the card, and change its key to play it again. */
export function FocusGlow({ radius }: { radius: number }) {
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const to = (toValue: number, duration: number) => Animated.timing(opacity, {
      duration, easing: Easing.inOut(Easing.quad), toValue, useNativeDriver: true,
    });
    // The delay lets the list finish scrolling first.
    const glow = Animated.sequence([
      Animated.delay(350), to(1, 350), to(0.35, 450), to(1, 450), Animated.delay(1400), to(0, 900),
    ]);
    glow.start();
    return () => glow.stop();
  }, [opacity]);

  return <Animated.View pointerEvents="none" style={[styles.glow, { borderRadius: radius, opacity }]} />;
}

const styles = StyleSheet.create({
  glow: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(59, 110, 246, 0.10)',
    borderColor: THEME_ACCENT,
    borderWidth: 2,
  },
});
