// Watching an entry being written again. Deleted words fade where they were, struck through (colour is never the only
// signal); long pauses are shortened and named on screen; the slider shows where they fell. With Reduce Motion the
// replay does not start by itself and nothing fades: each step is shown whole. With VoiceOver it does not start by
// itself either, and opens on the finished text, to be stepped through. Leaving the app pauses it.
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, type LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';

import { Body, Button, Chip, Chips, Muted, Screen } from '@/components/ui';
import { monoNow } from '@/lib/edits';
import { readHistory } from '@/lib/history';
import { clock, describe, GHOST_MS, opening, type Pref, pieces, span, type Timeline } from '@/lib/replay';
import { F, NUM, S, themed, useC } from '@/theme';

const SPEEDS = [1, 2, 4] as const;

export default function ReplayScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const st = useSt();
  const c = useC();
  // A read that fails says so and offers Try again; it is never shown as "no writing history" (QA sweep 2026-11-24, B07).
  const [read, setRead] = useState(() => readHistory(id));
  const tl = read.kind === 'ok' ? read.tl : null;
  const [ms, setMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [still, setStill] = useState(false);
  // Set while stepping: exactly how many edits are shown, so edits that share a moment are each a step of their own.
  const [step, setStep] = useState<number | null>(null);
  const msRef = useRef(0);
  useEffect(() => { msRef.current = ms; }, [ms]);
  // Set once the reader has taken over (played, paused, stepped, dragged) or left the app: from then on a late answer
  // about their settings never starts the replay or moves it (QA sweep 2026-11-24, B11).
  const moved = useRef(false);

  // Each setting is asked on its own; one that cannot be read counts as unknown, and unknown never starts the replay by
  // itself (B09: a failed Reduce Motion query used to start it, even with VoiceOver on). The rules are in opening().
  useEffect(() => {
    let live = true;
    const ask = (q: () => Promise<boolean>): Promise<Pref> => q().then(v => v, () => undefined);
    void Promise.all([ask(AccessibilityInfo.isReduceMotionEnabled), ask(AccessibilityInfo.isScreenReaderEnabled)]).then(([r, sr]) => {
      if (!live) return;
      const o = opening(r, sr);
      setStill(o.still);
      if (moved.current || !tl) return;
      if (o.finished) { setStep(tl.length); setMs(tl.duration); } else if (o.autoplay && AppState.currentState === 'active') setPlaying(true); // never while the app is away or half-hidden (Codex re-read 2026-11-24, 5)
    });
    return () => { live = false; };
  }, [tl]);

  // Pause when the app goes to the background, so it does not jump ahead on return.
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => { if (s !== 'active') { moved.current = true; setPlaying(false); } });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!playing || !tl) return;
    // Frame times from the clock that only moves forward: a change to the phone's time never jumps or stalls it (B12).
    let last = monoNow();
    let raf = 0;
    const tick = () => {
      const now = monoNow();
      // At most a quarter second per frame: a stalled frame never skips the writing ahead.
      const next = Math.min(tl.duration, msRef.current + Math.min(250, Math.max(0, now - last)) * speed);
      last = now;
      msRef.current = next;
      setMs(next);
      if (next >= tl.duration) { setPlaying(false); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, tl]);

  if (!tl) {
    return (
      <Screen>
        {read.kind === 'unreadable' ? (
          <>
            <Body>The writing history of this entry could not be read just now. Nothing was changed.</Body>
            <Button label="Try again" onPress={() => setRead(readHistory(id))} testID="retry" />
          </>
        ) : (
          <Body>{read.kind === 'missing' ? 'This entry is no longer here.'
            : read.kind === 'damaged' ? 'The writing history of this entry could not be read back. The text is safe.'
              : 'This entry has no writing history to replay.'}</Body>
        )}
      </Screen>
    );
  }

  const f = step === null ? tl.frame(ms) : tl.frame(ms, step);
  const banner = tl.bannerAt(ms);
  const atEnd = ms >= tl.duration;

  const goTo = (n: number) => {
    n = Math.max(0, Math.min(tl.length, n));
    moved.current = true;
    setPlaying(false);
    // Land on edit n itself, before any of its deleted words have faded.
    setStep(n);
    setMs(tl.timeOf(n));
    if (n > 0) AccessibilityInfo.announceForAccessibility(describe(tl, n - 1));
  };
  const toggle = () => {
    if (!playing && atEnd) setMs(0);
    moved.current = true;
    setStep(null);
    setPlaying(p => !p);
  };

  return (
    // The slider, clock and buttons sit in a bar of their own under the text, outside the page's scrolling, as in a
    // media player: inside it, the page's own scrolling took a sideways drag over part-way (robot runs 11-13; turning
    // scrolling off while held came too late, after the drag had started). Long text scrolls above them.
    <Screen edges={['left', 'right', 'bottom']} footer={
      <View style={st.dock}>
        <Scrubber tl={tl} ms={ms} onSeek={m => { moved.current = true; setPlaying(false); setStep(null); setMs(m); }} onStep={d => goTo(f.n + d)} />
        <View style={st.clockRow}>
          {/* Long pauses are shortened in the replay, so this clock is playback time, never the real time (B14). */}
          <View style={st.clockPair}>
            <Muted maxFontSizeMultiplier={DOCK_MAX}>Playback</Muted>
            <Text style={st.clock} testID="replay-clock" maxFontSizeMultiplier={DOCK_MAX}>{clock(ms)} / {clock(tl.duration)}</Text>
          </View>
          <Muted maxFontSizeMultiplier={DOCK_MAX}>Written over {span(tl.realDuration)}{tl.sittings > 1 ? `, ${tl.sittings} sittings` : ''}</Muted>
        </View>
        <View style={st.controls}>
          <Ctl label="Back one step" glyph="‹" onPress={() => goTo(f.n - 1)} testID="step-back" />
          <Ctl label={playing ? 'Pause' : atEnd ? 'Play again' : 'Play'} glyph={playing ? 'Pause' : atEnd ? 'Again' : 'Play'} onPress={toggle}
            testID="play" wide />
          <Ctl label="Forward one step" glyph="›" onPress={() => goTo(f.n + 1)} testID="step-forward" />
        </View>
      </View>
    }>
      <View style={st.page} accessible accessibilityLabel={`Text so far: ${f.text || 'empty'}`} testID="replay-page">
        <Text style={st.text} testID="replay-text">
          {render(f.text, f.ghosts, f.caret, playing || !atEnd, still, st, c.ghost)}
        </Text>
      </View>
      <Text style={st.banner} accessibilityLiveRegion="polite" testID="replay-banner">
        {banner ? (banner.kind === 'sitting' ? `Later, after ${span(banner.real)}` : `Paused ${span(banner.real)}`) : ' '}
      </Text>
      <Chips>
        {SPEEDS.map(s => <Chip key={s} label={`${s}×`} on={speed === s} onPress={() => setSpeed(s)} hint={`Plays at ${s} times speed`} />)}
      </Chips>
      <Muted>Step {f.n} of {tl.length}. Long pauses are shortened in playback.</Muted>
    </Screen>
  );
}

type St = ReturnType<typeof useSt>;
function render(text: string, ghosts: ReturnType<Timeline['frame']>['ghosts'], caret: number, showCaret: boolean, still: boolean,
  st: St, ghostColour: string) {
  const out: React.ReactNode[] = [];
  let pos = 0;
  let k = 0;
  const plain = (s: string) => {
    // the caret sits inside the plain text
    if (showCaret && caret >= pos && caret <= pos + s.length) {
      const cut = caret - pos;
      if (cut > 0) out.push(s.slice(0, cut));
      out.push(<Text key={`c${k++}`} style={st.caret}>|</Text>);
      if (cut < s.length) out.push(s.slice(cut));
      showCaret = false;
    } else if (s) out.push(s);
    pos += s.length;
  };
  for (const p of pieces(text, ghosts)) {
    if (p.ghost === undefined) plain(p.s);
    else {
      const opacity = still ? 0.7 : Math.max(0.15, 1 - p.ghost / GHOST_MS);
      out.push(<Text key={`g${k++}`} style={[st.ghost, { color: ghostColour, opacity }]} accessibilityLabel={`deleted: ${p.s}`}>{p.s}</Text>);
    }
  }
  if (showCaret) out.push(<Text key="c-end" style={st.caret}>|</Text>);
  return out;
}

// The fixed bar under the page grows with the reader's text size only so far, as media players' bars do: past that it
// would push the writing itself off a small screen (Codex re-judge 5). The page's own text grows without limit.
const DOCK_MAX = 1.6;

function Ctl({ label, glyph, onPress, testID, wide }: { label: string; glyph: string; onPress: () => void; testID: string; wide?: boolean }) {
  const st = useSt();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} testID={testID}
      style={({ pressed }) => [st.ctl, wide && st.ctlWide, pressed && { opacity: 0.7 }]}>
      <Text style={[st.ctlText, wide && st.ctlTextWide]} maxFontSizeMultiplier={DOCK_MAX}>{glyph}</Text>
    </Pressable>
  );
}

/**
 * The slider: drag or tap to move through the writing. Ticks show long pauses, new sittings, and big pastes and cuts
 * (every mark the replay names; QA sweep 2026-11-24, B13: pastes were left off and big cuts were never marked).
 */
function Scrubber({ tl, ms, onSeek, onStep }: {
  tl: Timeline; ms: number; onSeek: (ms: number) => void; onStep: (d: number) => void;
}) {
  const st = useSt();
  const w = useRef(1);
  const left = useRef(0);
  const seek = (x: number) => onSeek(Math.max(0, Math.min(1, x / w.current)) * tl.duration);
  const frac = tl.duration ? ms / tl.duration : 0;
  return (
    <View
      style={st.track}
      onLayout={(e: LayoutChangeEvent) => { w.current = Math.max(1, e.nativeEvent.layout.width); }}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      // locationX is measured from whatever view is under the finger, so once a drag leaves the slider it is wrong
      // (dragging past the end stopped short: robot run 11). The slider's own left edge is fixed at the first touch.
      onResponderGrant={e => {
        left.current = e.nativeEvent.pageX - e.nativeEvent.locationX;
        seek(e.nativeEvent.locationX);
      }}
      onResponderMove={e => seek(e.nativeEvent.pageX - left.current)}
      // Where the finger lifts is where the slider ends, even if the last move reported fell short of it.
      onResponderRelease={e => seek(e.nativeEvent.pageX - left.current)}
      onResponderTerminationRequest={() => false}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Position in the writing"
      accessibilityValue={{ text: `${clock(ms)} of ${clock(tl.duration)}` }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={e => onStep(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
      testID="scrubber">
      <View style={st.rail} pointerEvents="none" />
      {tl.marks.map(m => (
        <View key={`${m.kind}${m.i}`} pointerEvents="none" testID={`tick-${m.kind}`}
          style={[m.kind === 'sitting' ? st.tickSitting : m.kind === 'cut' ? st.tickCut : st.tick, { left: `${(tl.playT[m.i] / tl.duration) * 100}%` }]} />
      ))}
      <View style={[st.fill, { width: `${frac * 100}%` }]} pointerEvents="none" />
      <View style={[st.knob, { left: `${frac * 100}%` }]} pointerEvents="none" />
    </View>
  );
}

const useSt = themed(c => StyleSheet.create({
  page: { backgroundColor: c.card, borderRadius: 16, borderWidth: 1, borderColor: c.line, padding: S.m, minHeight: 240, marginTop: S.s },
  text: { fontFamily: F.serif, fontSize: 19, lineHeight: 29, color: c.text },
  ghost: { textDecorationLine: 'line-through' },
  caret: { color: c.accent, fontWeight: '300' },
  banner: { fontFamily: F.sans, fontSize: 15, fontWeight: '600', color: c.mark, textAlign: 'center', minHeight: 22 },
  track: { height: 44, justifyContent: 'center' },
  rail: { position: 'absolute', left: 0, right: 0, height: 4, borderRadius: 2, backgroundColor: c.line },
  fill: { position: 'absolute', left: 0, height: 4, borderRadius: 2, backgroundColor: c.accent },
  tick: { position: 'absolute', width: 2, height: 12, marginLeft: -1, backgroundColor: c.mark },
  // A cut sits below the rail, so a cut and a pasted block at the same moment are both seen (Codex re-read 2026-11-24, 12).
  tickCut: { position: 'absolute', width: 2, height: 8, top: 31, marginLeft: -1, backgroundColor: c.mark },
  tickSitting: { position: 'absolute', width: 3, height: 20, marginLeft: -1.5, backgroundColor: c.mark },
  knob: { position: 'absolute', width: 20, height: 20, borderRadius: 10, marginLeft: -10, backgroundColor: c.accent },
  clockRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: S.s },
  clockPair: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  clock: { fontFamily: F.sans, fontSize: 15, color: c.text, ...NUM },
  controls: { flexDirection: 'row', gap: S.s },
  dock: { paddingHorizontal: S.m, paddingTop: S.s, paddingBottom: S.s, gap: S.s, maxWidth: 640, width: '100%', alignSelf: 'center',
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line, backgroundColor: c.bg },
  ctl: { minHeight: 50, minWidth: 56, borderRadius: 14, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, alignItems: 'center',
    justifyContent: 'center' },
  ctlWide: { flex: 1, backgroundColor: c.accent, borderColor: c.accent },
  ctlText: { fontFamily: F.sans, fontSize: 26, color: c.text },
  ctlTextWide: { fontSize: 17, fontWeight: '600', color: c.accentText },
}));
