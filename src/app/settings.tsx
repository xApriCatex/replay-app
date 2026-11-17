// Settings: income sources, the set-aside share, getting data out and back in, and deleting it.
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { attempt } from '@/components/attempt';
import { confirm, notify } from '@/components/confirm';
import { saveBackup } from '@/components/save-backup';
import { Body, Chip, Chips, Group, H2, Muted, Row, Screen, SwitchRow } from '@/components/ui';
import { readBackup } from '@/lib/backup';
import { applyRestore } from '@/lib/files';
import { lockIsOn, setLock } from '@/lib/lock';
import { NEEDS_PRO, usePro } from '@/lib/pro';
import { clearFiles, pickText } from '@/lib/share';
import { deleteEverything, setSetting, useData } from '@/lib/store';
import { tidyNow } from '@/lib/tidy';
import { today } from '@/lib/taxyear';

const SHARES = [15, 20, 25, 30, 35, 40];

export default function Settings() {
  const d = useData();
  const n = d.entries.length;
  const active = d.businesses.filter(b => !b.archived).length;
  const { pro } = usePro();
  const [locked, setLocked] = useState(false);
  useEffect(() => { void lockIsOn().then(setLocked).catch(() => undefined); }, []);

  const changeLock = async (on: boolean) => {
    if (on && !pro) { router.push('/pro'); notify('Replay Pro', NEEDS_PRO.lock); return; }
    try { if (await setLock(on)) setLocked(on); } catch (e) { notify("Couldn't change the app lock", (e as Error).message); }
  };

  const restore = async () => {
    try {
      const text = await pickText();
      if (text === null) return; // cancelled; an empty file goes on to be refused in words
      const r = readBackup(text, today());
      const next = r.data;
      if (await confirm('Restore this backup?', `It has ${next.entries.length} entries. It replaces everything in Replay now (${n} entries).`, 'Restore')) {
        await applyRestore(r);
        notify('Restored', `${next.entries.length} entries are back.`);
      }
    } catch (err) {
      notify("Couldn't restore", (err as Error).message);
    }
  };

  const wipe = async () => {
    if (!(await confirm('Delete everything?', `This removes all ${n} entries and your income sources from this phone. Save a backup first if you might need them; HMRC expects records to be kept for at least 5 years after the 31 January deadline for each tax year. Files you already shared or saved elsewhere are not touched.`, 'Continue'))) return;
    if (await confirm('Are you sure?', 'This cannot be undone.', 'Delete everything')) {
      if (attempt(() => deleteEverything(), "Couldn't delete")) {
        clearFiles();
        tidyNow(); // the receipt photos go too (any that won't delete now go at the next tidy-up)
        void setLock(false).catch(() => undefined);
        router.replace('/welcome');
      }
    }
  };

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Group>
        <Row label="Replay Pro" value={pro ? 'On ›' : '›'} onPress={() => router.push('/pro')} />
      </Group>
      <Group>
        <Row label="Income sources" value={`${active} ›`} onPress={() => router.push('/businesses')} />
        <Row label="Mileage log" value={`${d.trips.length} ›`} onPress={() => router.push('/mileage')} />
      </Group>

      <H2>Set aside for tax</H2>
      <Muted>The share of your profit the Quarter screen suggests putting aside. Many people use 20 to 30%.</Muted>
      <Chips>{SHARES.map(p => <Chip key={p} label={`${p}%`} on={d.settings.setAsidePct === p} onPress={() => attempt(() => setSetting('setAsidePct', p))} />)}</Chips>
      <Muted>A rough guide to help you save, not tax advice. Changes on this screen are saved straight away.</Muted>

      <Group>
        <SwitchRow label="Vibration on tap" value={d.settings.haptics} onChange={v => attempt(() => setSetting('haptics', v))} />
        {/* testID: the robot run taps the switch itself, not its label (PLAYBOOK-qa.md) */}
        <SwitchRow label="App lock" testID="switch-lock" hint={pro ? 'Face ID or your passcode before Replay opens' : 'Part of Replay Pro'} value={locked}
          onChange={v => void changeLock(v)} />
      </Group>

      <H2>Your data</H2>
      <Group>
        <Row label="Save a backup" onPress={async () => {
          await saveBackup(today());
        }} />
        <Row label="Restore from a backup" onPress={restore} />
        <Row label="Delete everything" danger onPress={wipe} />
      </Group>
      <Group>
        <Row label="Privacy policy" onPress={() => router.push('/privacy')} />
      </Group>
      <View style={{ gap: 6 }}>
        <Body>Your records are kept on this phone (and in the phone&apos;s own backup, if it makes one). Replay has no account, no bank connection and no tracking, and sends nothing anywhere unless you share a file.</Body>
        <Muted>Keep records for at least 5 years after the 31 January deadline for each tax year.</Muted>
      </View>
    </Screen>
  );
}
