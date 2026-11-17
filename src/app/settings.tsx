import { router } from 'expo-router';
import { useState } from 'react';

import { attempt } from '@/components/attempt';
import { confirm, notify } from '@/components/confirm';
import { Body, Chip, Chips, Group, H2, Muted, Row, Screen, SwitchRow } from '@/components/ui';
import { deleteEntry, forgetHistory, getSetting, type HistoryMode, historyMode, listEntries, setSetting } from '@/lib/journal';

export default function Settings() {
  const [mode, setMode] = useState<HistoryMode | undefined>(historyMode());
  const [haptics, setHaptics] = useState(getSetting('haptics') !== '0');
  const pick = (m: HistoryMode) => { if (attempt(() => setSetting('historyMode', m))) setMode(m); };

  const forgetAll = async () => {
    const kept = listEntries().filter(e => e.history);
    if (!kept.length) { notify('Nothing to forget', 'No entry keeps writing history.'); return; }
    if (await confirm('Forget all writing history?', `How ${kept.length} entries were written is removed from this phone for good. The text of every entry stays.`, 'Forget all')) {
      if (attempt(() => kept.forEach(e => forgetHistory(e.id)))) notify('Forgotten', 'Only the text of your entries is kept now.');
    }
  };
  const deleteAll = async () => {
    const all = listEntries();
    if (await confirm('Delete everything?', `All ${all.length} entries and their history are removed from this phone for good.`, 'Delete everything')) {
      if (attempt(() => all.forEach(e => deleteEntry(e.id)))) router.dismissAll();
    }
  };

  return (
    <Screen>
      <H2>Writing history for new entries</H2>
      <Chips>
        <Chip label="Always keep" on={mode === 'always'} onPress={() => pick('always')} />
        <Chip label="Ask each time" on={mode === 'ask'} onPress={() => pick('ask')} />
        <Chip label="Text only" on={mode === 'never'} onPress={() => pick('never')} />
      </Chips>
      <Muted>You can also turn history off, or on, inside any entry while you write.</Muted>
      <Group>
        <SwitchRow label="Tap feedback" value={haptics} onChange={v => { if (attempt(() => setSetting('haptics', v ? '1' : '0'))) setHaptics(v); }} />
      </Group>
      <H2>Your data</H2>
      <Body>Everything is kept on this phone, locked while the phone is locked. Replay has no account and sends nothing anywhere.</Body>
      <Body>Like other apps&apos; data, the journal is included in your iPhone backups (iCloud or a computer), if you make them. Forgetting or deleting here cannot reach a backup that was already made.</Body>
      <Group>
        <Row label="Forget all writing history" onPress={forgetAll} hint="Keeps the text of every entry" />
        <Row label="Delete everything" onPress={deleteAll} danger />
      </Group>
    </Screen>
  );
}
