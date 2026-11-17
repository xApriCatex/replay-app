// The bar that says what just happened: "Saved −£12.50 · Repairs" or "Entry deleted. Undo".
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { attempt } from '@/components/attempt';
import { dismissProblem, fresh, retryRead, undoDelete, useNotices } from '@/lib/store';
import { F, themed } from '@/theme';

const READ_FAILED_BAR = "Replay couldn't open your saved records. Nothing is being saved, so nothing is overwritten. Close Replay fully and open it again.";
const problemText = (k: number) =>
  `${k === 1 ? 'Some saved data' : `${k} saved records`} couldn't be read and ${k === 1 ? 'is' : 'are'} left out. A copy was kept. Restore a backup if something is missing.`;

export function Notices() {
  const n = useNotices(); // selected state only: the bar never calls into the store while it draws
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  // A message newer than the last tick counts as fresh; one stamped before the phone's clock was moved back does not stick.
  const deleted = n.deleted && fresh(n.deleted.at, now, 8000) ? n.deleted : null;
  const flash = n.flash && fresh(n.flash.at, now, 5000) ? n.flash : null;
  const st = useSt();
  // VoiceOver ignores accessibilityLiveRegion (Android only), so each new message is spoken once on iOS (rule 41l).
  const spoken = deleted ? `deleted:${deleted.at}` : n.readFailed ? 'readFailed' : n.problem ? `problem:${n.problem}` : flash ? `flash:${flash.at}` : '';
  const words = deleted ? 'Entry deleted. Undo is available.' : n.readFailed ? READ_FAILED_BAR
    : n.problem ? problemText(n.problem) : flash ? flash.text : '';
  useEffect(() => {
    if (spoken && Platform.OS !== 'android') AccessibilityInfo.announceForAccessibility(words);
  }, [spoken]); // eslint-disable-line react-hooks/exhaustive-deps -- once per message, not on every tick
  if (deleted) {
    return (
      <View style={st.bar} accessibilityLiveRegion="polite">
        <Text style={st.text}>Entry deleted.</Text>
        <Pressable onPress={() => attempt(undoDelete, "Couldn't undo")} accessibilityRole="button" accessibilityLabel="Undo delete" hitSlop={12}>
          <Text style={[st.text, st.action]}>Undo</Text>
        </Pressable>
      </View>
    );
  }
  if (n.readFailed) {
    return (
      <View style={st.bar} accessibilityLiveRegion="polite">
        <Text style={st.text}>{READ_FAILED_BAR}</Text>
        <Pressable onPress={() => retryRead()} accessibilityRole="button" accessibilityLabel="Try again" hitSlop={12}>
          <Text style={[st.text, st.action]}>Try again</Text>
        </Pressable>
      </View>
    );
  }
  if (n.problem) {
    return (
      <View style={st.bar} accessibilityLiveRegion="polite">
        <Text style={st.text}>{problemText(n.problem)}</Text>
        <Pressable onPress={dismissProblem} accessibilityRole="button" accessibilityLabel="Dismiss" hitSlop={12}>
          <Text style={[st.text, st.action]}>OK</Text>
        </Pressable>
      </View>
    );
  }
  if (flash) return <View style={st.bar} accessibilityLiveRegion="polite"><Text style={st.text}>{flash.text}</Text></View>;
  return null;
}

const useSt = themed(c => StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, backgroundColor: c.text, borderRadius: 12,
    paddingHorizontal: 16, paddingVertical: 12 },
  text: { fontFamily: F.sans, fontSize: 16, lineHeight: 21, color: c.bg, flexShrink: 1 },
  action: { fontWeight: '700', textDecorationLine: 'underline' },
}));
