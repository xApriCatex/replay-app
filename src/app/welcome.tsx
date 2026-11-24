// The consent screen (App Review 2.5.14): nothing about how you write is kept until you choose here.
import { router } from 'expo-router';

import { attempt } from '@/components/attempt';
import { Body, Button, Card, H2, Muted, Screen, Title } from '@/components/ui';
import { type HistoryMode, setSetting } from '@/lib/journal';

export default function Welcome() {
  const pick = (m: HistoryMode) => {
    // A choice that could not be saved says so and stays here (QA sweep 2026-11-24, B04).
    if (attempt(() => setSetting('historyMode', m))) router.replace('/');
  };
  return (
    <Screen edges={['top', 'left', 'right', 'bottom']}>
      <Title>Replay</Title>
      <Body>A journal that can keep how you wrote, not only what you wrote.</Body>
      <Card>
        <H2>What writing history keeps</H2>
        <Body>While it is on, Replay saves every change you make as you type: the pauses, the words you delete, the sentences you rewrite. You can watch an entry being written again, at your own pace.</Body>
        <Body>Replay sends nothing anywhere. Like other apps&apos; data, the journal is included in your iPhone backups (iCloud or a computer), if you make them.</Body>
        <Body>You can see when it is on (the &quot;History on&quot; mark), turn it off for any entry, or forget an entry&apos;s history at any time and keep only the text.</Body>
      </Card>
      <Button label="Keep my writing history" onPress={() => pick('always')} big testID="consent-always"
        hint="Saves how each entry is written so you can replay it" />
      <Button label="Ask me for each entry" kind="quiet" onPress={() => pick('ask')} testID="consent-ask" />
      <Button label="Finished text only" kind="quiet" onPress={() => pick('never')} testID="consent-never"
        hint="Saves only the text, never the deleted words or pauses" />
      <Muted>You can change this later in Settings.</Muted>
    </Screen>
  );
}
