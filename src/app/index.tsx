// The journal: new entry, then every entry newest first.
import { Redirect, router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { attempt } from '@/components/attempt';
import { Body, Button, Card, Muted, Screen, Title } from '@/components/ui';
import { createEntry, historyMode, isBlank, listEntries, type Summary } from '@/lib/journal';
import { when } from '@/lib/replay';
import { useHistoryMode } from '@/lib/useSetting';
import { F, S, themed } from '@/theme';

export default function Journal() {
  const st = useSt();
  const [entries, setEntries] = useState<Summary[]>([]);
  const [asking, setAsking] = useState(false);
  const mode = useHistoryMode();
  useFocusEffect(useCallback(() => { setEntries(listEntries()); setAsking(false); }, []));
  if (!mode) return <Redirect href="/welcome" />;

  // Saving the new entry can fail (journal locked or full): say so and stay here, never crash (QA sweep 2026-11-24, B04).
  const start = (history: boolean) => {
    let id = '';
    if (attempt(() => { id = createEntry(history); })) router.push(`/write/${id}`);
  };
  // The choice is read from the journal at the tap, never from a copy taken earlier (B01).
  const onNew = () => {
    let now: ReturnType<typeof historyMode>;
    if (!attempt(() => { now = historyMode(); }, "Couldn't read the journal")) return;
    if (!now) router.replace('/welcome');
    else if (now === 'ask') setAsking(true);
    else start(now === 'always');
  };

  return (
    <Screen>
      <View style={st.top}>
        <Title>Replay</Title>
        <Pressable onPress={() => router.push('/settings')} accessibilityRole="button" accessibilityLabel="Settings" testID="open-settings"
          hitSlop={12} style={st.gear}>
          <Text style={st.gearText}>Settings</Text>
        </Pressable>
      </View>
      {asking ? (
        <Card>
          <Body>Keep the writing history for this entry?</Body>
          <Button label="Keep history" onPress={() => start(true)} testID="ask-keep" />
          <Button label="Text only" kind="quiet" onPress={() => start(false)} testID="ask-text" />
        </Card>
      ) : (
        <Button label="New entry" onPress={onNew} big testID="new-entry" />
      )}
      {entries.length === 0 ? <Muted>Your entries will appear here.</Muted> : null}
      {entries.map(e => {
        const first = e.first.trim().split('\n')[0] || 'Empty entry';
        return (
          <Pressable key={e.id} testID={`entry-${e.id}`} accessibilityRole="button"
            accessibilityLabel={`${when(e.created)}. ${first}.${e.history ? ' Writing history kept.' : ''}`}
            onPress={() => router.push(isBlank({ text: e.first, edits: e.edits }) ? `/write/${e.id}` : `/entry/${e.id}`)}
            style={({ pressed }) => [st.row, pressed && { opacity: 0.7 }]}>
            <View style={st.rowTop}>
              <Text style={st.date}>{when(e.created)}</Text>
              {e.history ? <Text style={st.pill}>History</Text> : null}
            </View>
            <Text style={st.first} numberOfLines={2}>{first}</Text>
          </Pressable>
        );
      })}
    </Screen>
  );
}

const useSt = themed(c => StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: S.s },
  gear: { minHeight: 44, justifyContent: 'center' },
  gearText: { fontFamily: F.sans, fontSize: 17, color: c.link, fontWeight: '600' },
  row: { backgroundColor: c.card, borderRadius: 14, borderWidth: 1, borderColor: c.line, padding: S.m, gap: 4 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: S.s },
  date: { fontFamily: F.sans, fontSize: 14, color: c.muted, flexShrink: 1 },
  pill: { fontFamily: F.sans, fontSize: 12, fontWeight: '600', color: c.muted, borderWidth: 1, borderColor: c.line, borderRadius: 8,
    paddingHorizontal: 6, paddingVertical: 1, overflow: 'hidden' },
  first: { fontFamily: F.serif, fontSize: 18, lineHeight: 25, color: c.text },
}));
