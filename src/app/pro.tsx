// Replay Pro: one purchase, no subscription. Says plainly what it adds and what stays free; the price is the App
// Store's own (never one we typed), and Restore is always here. No countdowns, no "only today".
import { useEffect } from 'react';
import { AccessibilityInfo, View } from 'react-native';

import { notify } from '@/components/confirm';
import { Body, Button, Card, H2, Muted, Screen } from '@/components/ui';
import { buy, FREE_FOREVER, PRO_FEATURES, restore, usePro } from '@/lib/pro';

export default function Pro() {
  const p = usePro();
  // VoiceOver hears a purchase problem as soon as it appears (rule 41l).
  useEffect(() => { if (p.error) AccessibilityInfo.announceForAccessibility(p.error); }, [p.error]);

  const onRestore = async () => {
    const r = await restore();
    if (r === 'restored') notify('Pro is on', 'Your purchase was found on this Apple account.');
    else if (r === 'none') notify('No purchase found', 'This Apple account has not bought Replay Pro. If you used a different Apple account, sign in with it in the App Store and try again.');
    else notify("Couldn't check", "Couldn't reach the App Store. Check your connection and try again.");
  };

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      {p.pro ? (
        <Card>
          <H2>Pro is on</H2>
          <Body>Thank you. Everything below is unlocked on this phone and on any phone signed in to the same Apple account.</Body>
        </Card>
      ) : null}

      <Card>
        <H2>What Pro adds</H2>
        {PRO_FEATURES.map(f => <Body key={f}>• {f}</Body>)}
      </Card>

      <Card>
        <H2>Free, with or without Pro</H2>
        {FREE_FOREVER.map(f => <Body key={f}>• {f}</Body>)}
        <Muted>Nothing you have already added is ever hidden or locked, with or without Pro.</Muted>
      </Card>

      {!p.pro ? (
        <View style={{ gap: 10 }}>
          <Body>{p.price ? `${p.price}, paid once. No subscription.` : 'One payment, no subscription. The price is shown by the App Store when you tap below.'}</Body>
          <Button label={p.busy ? 'Waiting for the App Store…' : p.price ? `Get Pro for ${p.price}` : 'Get Pro'} onPress={() => void buy()} disabled={p.busy || p.status === 'waiting'} big
            hint="Opens Apple's purchase sheet" />
          {p.error ? <Muted accessibilityLiveRegion="polite">{p.error}</Muted> : null}
        </View>
      ) : null}

      <View style={{ gap: 6 }}>
        <Button label="Restore purchase" kind="quiet" onPress={() => void onRestore()} disabled={p.busy}
          hint="Checks whether this Apple account already bought Pro" />
        <Muted>Bought Pro before, on this or another iPhone? Restore brings it back at no cost.</Muted>
      </View>
    </Screen>
  );
}
