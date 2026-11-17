import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { LockGate } from '@/components/lock-gate';
import { startPro } from '@/lib/pro';
import { finishCleanup } from '@/lib/share';
import { startTidy } from '@/lib/tidy';
import { F, useC } from '@/theme';

export default function RootLayout() {
  const c = useC();
  // Rule 42w: a clean-up Delete everything could not finish in an earlier run is finished at launch.
  useEffect(() => { finishCleanup(); }, []);
  // Pro: check the purchase with the App Store; and remove receipt photos nothing points at any more (rule 42w).
  useEffect(() => { void startPro(); startTidy(); }, []);
  const base = c.scheme === 'dark' ? DarkTheme : DefaultTheme;
  const theme = { ...base, colors: { ...base.colors, background: c.bg, card: c.bg, text: c.text, border: c.line, primary: c.accent } };
  const pushed = { headerShown: true, headerStyle: { backgroundColor: c.bg }, headerTintColor: c.text, headerShadowVisible: false,
    headerTitleStyle: { fontFamily: F.serif, fontWeight: '600' as const }, headerBackButtonDisplayMode: 'minimal' as const };
  return (
    <ThemeProvider value={theme}>
      <StatusBar style={c.scheme === 'dark' ? 'light' : 'dark'} />
      <LockGate>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="add" options={{ presentation: 'modal', contentStyle: { backgroundColor: c.bg } }} />
        <Stack.Screen name="welcome" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        <Stack.Screen name="settings" options={{ ...pushed, title: 'Settings' }} />
        <Stack.Screen name="businesses" options={{ ...pushed, title: 'Income sources' }} />
        <Stack.Screen name="privacy" options={{ ...pushed, title: 'Privacy' }} />
        <Stack.Screen name="pro" options={{ ...pushed, title: 'Replay Pro' }} />
        <Stack.Screen name="mileage" options={{ ...pushed, title: 'Mileage' }} />
      </Stack>
      </LockGate>
    </ThemeProvider>
  );
}
