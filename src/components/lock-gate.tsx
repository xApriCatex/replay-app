// The app lock's cover (Pro). With the lock on, the book is covered at launch and whenever Replay goes to the
// background, and shows again after Face ID or the passcode. The cover also goes up when the app is only paused (the
// app switcher), so the switcher's picture never shows the figures. With the lock off, nothing is ever covered.
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';

import { lockIsOn, onLockChange, unlock } from '@/lib/lock';
import { useC } from '@/theme';

import { Body, Button, Title } from './ui';

type Gate = 'checking' | 'locked' | 'open';

// Screens that float above the gate in their own native window (the full-size receipt is a Modal) cannot be covered by
// the gate's own view, so they read this and cover or close themselves: covered = the switcher's picture must show
// nothing; locked = the book is shut until Face ID, so the floating screen steps aside to leave the Unlock button reachable.
const Cover = createContext({ covered: false, locked: false, retry: () => {} });
export const useLockCover = () => useContext(Cover);

export function LockGate({ children }: { children: ReactNode }) {
  const [gate, setGate] = useState<Gate>('checking');
  const [paused, setPaused] = useState(false);
  const on = useRef(false);
  const asking = useRef(false);

  const tryUnlock = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    try {
      if (await unlock()) setGate('open');
    } finally {
      asking.current = false;
    }
  }, []);

  useEffect(() => {
    let live = true;
    void (async () => {
      on.current = await lockIsOn();
      if (!live) return;
      if (!on.current) { setGate('open'); return; }
      setGate('locked');
      await tryUnlock();
    })();
    const sub = AppState.addEventListener('change', s => {
      if (s === 'inactive') { if (on.current) setPaused(true); return; }
      if (s === 'background') {
        void lockIsOn().then(v => { on.current = v; if (v) setGate('locked'); });
        return;
      }
      if (s === 'active') {
        setPaused(false);
        void lockIsOn().then(v => {
          on.current = v;
          if (!v) setGate('open');
          else setGate(g => { if (g === 'locked') void tryUnlock(); return g; });
        });
      }
    });
    // A lock just turned on in Settings covers the app switcher at once, not only after the next trip to the background.
    const off = onLockChange(v => { on.current = v; });
    return () => { live = false; sub.remove(); off(); };
  }, [tryUnlock]);

  const covered = gate !== 'open' || paused;
  const value = { covered, locked: gate === 'locked', retry: () => void tryUnlock() };
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }} importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={covered}>
        <Cover.Provider value={value}>{children}</Cover.Provider>
      </View>
      <Cover.Provider value={value}><LockCover /></Cover.Provider>
    </View>
  );
}

/**
 * The cover itself. LockGate draws it over the main view; every screen iOS shows in a window of its own (a `modal` or
 * `fullScreenModal` route, which sits above LockGate's view) draws it too, as its last child (rule 42x). While locked
 * it carries the Unlock button, so a sheet left open is never in the way and nothing typed in it is lost.
 */
export function LockCover() {
  const c = useC();
  const { covered, locked, retry } = useLockCover();
  if (!covered) return null;
  return (
    <View testID="lock-cover" style={[StyleSheet.absoluteFill, st.cover, { backgroundColor: c.bg }]} accessibilityViewIsModal>
      {locked ? (
        <>
          <Title>Replay is locked</Title>
          <Body>Use Face ID or your passcode to open your records.</Body>
          <Button label="Unlock" big onPress={retry} hint="Asks for Face ID or your passcode" />
        </>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  cover: { justifyContent: 'center', padding: 24, gap: 16 },
});
