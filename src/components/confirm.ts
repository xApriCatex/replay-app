import { Alert } from 'react-native';

/** Asks before something that can't be undone. Resolves true if the user agrees. */
export function confirm(title: string, message: string, ok: string): Promise<boolean> {
  return new Promise(resolve =>
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: ok, style: 'destructive', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) }),
  );
}

export function notify(title: string, message: string) {
  Alert.alert(title, message);
}
