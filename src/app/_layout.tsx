import { DarkTheme, DefaultTheme, type ErrorBoundaryProps, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';

import { Body, Button, Muted, Screen, Title } from '@/components/ui';
import { openJournal } from '@/lib/open';
import { F, useC } from '@/theme';

/** Opens the journal; true when it is open, otherwise what went wrong. */
function tryOpen(): true | unknown {
  try { openJournal(); return true; } catch (e) { return e; }
}

/**
 * Shown when the journal cannot be opened, or a screen fails: the saved entries are kept and Try again starts over
 * (a screen that failed may have saved its last change, so it never claims nothing changed: Codex re-read 2026-11-24, 6). The
 * app used to open half-started, and the next write could replace the journal with an empty one (QA sweep 2026-11-24, B03).
 */
function Trouble({ title, error, retry }: { title: string; error: unknown; retry: () => void }) {
  return (
    <Screen edges={['top', 'left', 'right', 'bottom']}>
      <Title>Replay</Title>
      <Body>{title} Your saved entries are kept on this phone.</Body>
      <Body>This can happen when the phone is short of space or still locked. Try again in a moment.</Body>
      <Button label="Try again" onPress={retry} big testID="retry" />
      <Muted>{error instanceof Error ? error.message : String(error)}</Muted>
    </Screen>
  );
}

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return <Trouble title="Something went wrong on this screen." error={error} retry={() => { void retry(); }} />;
}

export default function RootLayout() {
  const c = useC();
  const [open, setOpen] = useState(tryOpen);
  if (open !== true) {
    return <Trouble title="Replay could not open your journal." error={open} retry={() => setOpen(tryOpen())} />;
  }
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
