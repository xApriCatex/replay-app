import { Redirect, router } from 'expo-router';

import { attempt } from '@/components/attempt';
import { confirm, notify } from '@/components/confirm';
import { Body, Chip, Chips, Group, H2, Muted, Row, Screen, SwitchRow } from '@/components/ui';
import { deleteEverything, forgetAllHistory, type HistoryMode, listEntries, setSetting } from '@/lib/journal';
import { useHistoryMode, useSetting } from '@/lib/useSetting';

export default function Settings() {
  // Both shown straight from the journal, so they always match what is saved (QA sweep 2026-11-24, B01).
  const mode = useHistoryMode();
  const haptics = useSetting('haptics') !== '0';
  const pick = (m: HistoryMode) => { attempt(() => setSetting('historyMode', m)); };
  const count = (keep: (e: { history: number }) => boolean) => {
    let n = -1;
    attempt(() => { n = listEntries().filter(keep).length; }, "Couldn't read the journal");
    return n;
  };

  // Each is one change to the whole journal: it is done for every entry or, if it fails, for none (B05).
  const forgetAll = async () => {
    const n = count(e => !!e.history);
    if (n < 0) return;
    if (!n) { notify('Nothing to forget', 'No entry keeps writing history.'); return; }
    if (await confirm('Forget all writing history?', `How ${n} ${n === 1 ? 'entry was' : 'entries were'} written is removed from this phone for good. The text of every entry stays.`, 'Forget all')) {
      if (attempt(forgetAllHistory)) notify('Forgotten', 'Only the text of your entries is kept now.');
    }
  };
  const deleteAll = async () => {
    const n = count(() => true);
    if (n < 0) return;
    if (await confirm('Delete everything?', `${n === 1 ? 'The 1 entry and its' : `All ${n} entries and their`} history are removed from this phone for good.`, 'Delete everything')) {
      if (attempt(deleteEverything)) router.dismissAll();
    }
  };

  // Opened by a link on a fresh install: the welcome screen explains what history keeps before anyone can pick it (rule 43w).
  if (!mode) return <Redirect href="/welcome" />;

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
        <SwitchRow label="Tap feedback" value={haptics} onChange={v => { attempt(() => setSetting('haptics', v ? '1' : '0')); }} />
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
