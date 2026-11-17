// First run: the promise, then the first income source. No account.
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { attempt } from '@/components/attempt';
import { LockCover } from '@/components/lock-gate';
import { Notices } from '@/components/notices';
import { Body, Button, Card, Field, Muted, Screen, Segmented, Title } from '@/components/ui';
import type { BusinessKind } from '@/lib/categories';
import { saveBusiness, setSetting, useData } from '@/lib/store';

// iOS shows this screen in a window of its own, above the app lock's cover: it draws the cover itself (rule 42x).
export default function WelcomeScreen() {
  return (
    <View style={{ flex: 1 }}>
      <Welcome />
      <LockCover />
    </View>
  );
}

function Welcome() {
  const d = useData();
  const [step, setStep] = useState(d.businesses.length ? 2 : 1);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<BusinessKind>('self');

  const finish = () => {
    if (!name.trim() && !d.businesses.length) return;
    const ok = attempt(() => {
      if (name.trim()) saveBusiness({ name: name.trim(), kind });
      setSetting('onboarded', true);
    });
    if (ok) router.replace('/');
  };

  return (
    <Screen edges={['top', 'left', 'right', 'bottom']}>
      <View style={{ height: 24 }} />
      <Notices />{/* a failed read lands here looking like a first run; the bar says the records are not lost */}
      {step === 1 ? (
        <>
          <Title>Your tax records, kept in seconds</Title>
          <Body>Replay keeps the records Making Tax Digital asks for, sorted into HMRC&apos;s own categories as you go.</Body>
          <Card style={{ gap: 6 }}>
            <Body>· No account and no bank login.</Body>
            <Body>· Kept on this phone, not on any server.</Body>
            <Body>· Exporting your figures is always free.</Body>
          </Card>
          <Button label="Get started" big onPress={() => setStep(2)} />
        </>
      ) : (
        <>
          <Title>Your first income source</Title>
          <Body>Give it a name you&apos;ll recognise. If you have more than one, like a trade and a rental flat, you can add the others later.</Body>
          <Segmented options={[['self', 'Self-employed work'], ['property', 'Rental property']]} value={kind} onChange={setKind} />
          <Field placeholder={kind === 'self' ? 'e.g. Plumbing, Etsy shop, Deliveries' : 'e.g. Flat 2, 14 Mill Lane'} value={name} onChangeText={setName}
            onSubmitEditing={finish} returnKeyType="done" accessibilityLabel="Name of the income source" autoFocus />
          <Button label={name.trim() ? `Start with ${name.trim()}` : d.businesses.length ? `Carry on with ${d.businesses[0].name}` : 'Type a name to start'} big
            disabled={!name.trim() && !d.businesses.length} onPress={finish} />
          <Muted>Replay is a record keeper, not tax advice.</Muted>
        </>
      )}
    </Screen>
  );
}
