import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';
import React from 'react';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import App from './App';

function Root() {
  return (
    <SafeAreaProvider>
      <KeyboardProvider
        navigationBarTranslucent
        preload={false}
        preserveEdgeToEdge
        statusBarTranslucent
      >
        <App />
      </KeyboardProvider>
    </SafeAreaProvider>
  );
}

registerRootComponent(Root);
