// Any link or address the app doesn't know: say so plainly and offer the way home.
import { router, Stack } from 'expo-router';

import { Body, Button, Screen, Title } from '@/components/ui';

export default function NotFound() {
  return (
    <Screen edges={['top', 'left', 'right', 'bottom']}>
      <Stack.Screen options={{ headerShown: false }} />
      <Title>Page not found</Title>
      <Body>That link doesn&apos;t go anywhere in Replay. Your records are safe.</Body>
      <Button label="Go to the Quarter screen" onPress={() => router.replace('/')} />
    </Screen>
  );
}
