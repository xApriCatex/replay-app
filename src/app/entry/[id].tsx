// One finished entry: the text, the way into its replay, and what happened while writing it (only when asked).
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Fragment, useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { attempt } from '@/components/attempt';
import { confirm } from '@/components/confirm';
import { Body, Button, Card, Group, Muted, Screen, SwitchRow } from '@/components/ui';
import { deleteEntry, type Entry, forgetHistory, getEntry, loadEdits } from '@/lib/journal';
import { numbers, processMarks, span, Timeline, when } from '@/lib/replay';
import { F, NUM, S, themed } from '@/theme';

export default function EntryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const st = useSt();
  const [entry, setEntry] = useState<Entry | undefined>(() => getEntry(id));
  const [showMarks, setShowMarks] = useState(false);
  const [details, setDetails] = useState(false);
  useFocusEffect(useCallback(() => { setEntry(getEntry(id)); }, [id]));

  const tl = useMemo(() => {
    if (!entry?.history || !entry.edits) return null;
    try { return new Timeline(entry.base, loadEdits(id), entry.text); } catch { return 'damaged' as const; }
  }, [entry, id]);

  if (!entry) return <Screen><Body>This entry is no longer here.</Body></Screen>;
  const good = tl && tl !== 'damaged' ? tl : null;

  const forget = async () => {
    if (await confirm('Forget how this was written?', 'The pauses and deleted words are removed from this phone for good. The text stays.', 'Forget')) {
      if (attempt(() => forgetHistory(id))) setEntry(getEntry(id));
    }
  };
  const remove = async () => {
    if (await confirm('Delete this entry?', 'The text and its history are removed from this phone for good.', 'Delete')) {
      if (attempt(() => deleteEntry(id))) router.back();
    }
  };

  const marks = good && showMarks ? processMarks(good) : [];
  const n = good ? numbers(good) : null;

  return (
    <Screen>
      <Muted>{when(entry.created)}</Muted>
      <Text style={st.text} testID="entry-text" selectable>
        {marks.length ? withMarks(entry.text, marks, st.mark) : entry.text}
      </Text>
      {good ? (
        <>
          <Button label="Watch how you wrote this" onPress={() => router.push(`/replay/${id}`)} big testID="watch" />
          <Group>
            <SwitchRow label="Show where you paused and rewrote" value={showMarks} onChange={setShowMarks} testID="marks-toggle"
              hint="Marks what happened, nothing more" />
            <SwitchRow label="Details" value={details} onChange={setDetails} testID="details-toggle" />
          </Group>
          {details && n ? (
            <Card>
              <Line label="Words kept" value={String(n.kept)} />
              <Line label="Characters taken out on the way" value={String(n.takenOut)} />
              <Line label="Time spent writing" value={span(n.activeMs)} />
              <Line label="From first word to last" value={span(n.elapsedMs)} />
              <Line label="Sittings" value={String(n.sittings)} />
            </Card>
          ) : null}
        </>
      ) : null}
      {tl === 'damaged' ? <Muted>The writing history of this entry could not be read back. The text is safe.</Muted> : null}
      <Button label="Continue writing" kind="quiet" onPress={() => router.push(`/write/${id}`)} testID="continue" />
      {entry.history ? <Button label="Forget how this was written" kind="quiet" onPress={forget} testID="forget" /> : null}
      <Button label="Delete entry" kind="danger" onPress={remove} testID="delete" />
      {!entry.history ? <Muted>No writing history is kept for this entry.</Muted> : null}
    </Screen>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  const st = useSt();
  return (
    <View style={st.line} accessible accessibilityLabel={`${label}: ${value}`}>
      <Muted style={{ flexShrink: 1 }}>{label}</Muted>
      <Text style={st.value}>{value}</Text>
    </View>
  );
}

/** The text with a small plain-words note where writing paused or words were taken out. */
function withMarks(text: string, marks: ReturnType<typeof processMarks>, style: object) {
  const out = [];
  let pos = 0;
  marks.forEach((m, i) => {
    const at = Math.max(pos, Math.min(text.length, m.pos));
    out.push(<Fragment key={`t${i}`}>{text.slice(pos, at)}</Fragment>);
    const label = m.kind === 'pause' ? ` paused ${span(m.amount)} ` : ` ${m.amount} characters taken out `;
    out.push(<Text key={`m${i}`} style={style}>{`[${label.trim()}]`}</Text>);
    pos = at;
  });
  out.push(<Fragment key="end">{text.slice(pos)}</Fragment>);
  return out;
}

const useSt = themed(c => StyleSheet.create({
  text: { fontFamily: F.serif, fontSize: 19, lineHeight: 29, color: c.text },
  mark: { fontFamily: F.sans, fontSize: 13, color: c.mark, fontWeight: '600' },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: S.s },
  value: { fontFamily: F.sans, fontSize: 17, color: c.text, ...NUM },
}));
