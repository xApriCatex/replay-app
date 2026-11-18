import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { openJournal } from '@/lib/open';
import { F, useC } from '@/theme';

openJournal();

export default function RootLayout() {
  const c = useC();
  const base = c.scheme === 'dark' ? DarkTheme : DefaultTheme;
  const theme = { ...base, colors: { ...base.colors, background: c.bg, card: c.bg, text: c.text, border: c.line, primary: c.accent } };
  const pushed = { headerShown: true, headerStyle: { backgroundColor: c.bg }, headerTintColor: c.text, headerShadowVisible: false,
    headerTitleStyle: { fontFamily: F.serif, fontWeight: '600' as const }, headerBackButtonDisplayMode: 'minimal' as const };
  return (
    <ThemeProvider value={theme}>
      <StatusBar style={c.scheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="welcome" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        <Stack.Screen name="write/[id]" options={{ ...pushed, title: '' }} />
        <Stack.Screen name="entry/[id]" options={{ ...pushed, title: '' }} />
        {/* From iOS 26 a sideways swipe anywhere on a pushed page goes back, and it took every slider drag over (robot
            runs 11-15: the slider stayed where the finger landed). Here back is the edge swipe or the Back button only. */}
        <Stack.Screen name="replay/[id]" options={{ ...pushed, title: 'Replay', fullScreenGestureEnabled: false }} />
        <Stack.Screen name="settings" options={{ ...pushed, title: 'Settings' }} />
      </Stack>
    </ThemeProvider>
  );
}
