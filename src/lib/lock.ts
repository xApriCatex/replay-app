// Browser preview: the app lock can be switched (to check the screens) but a browser has no Face ID, so it never locks.
import { isPro, NEEDS_PRO } from './pro';
import { readSecret, writeSecret } from './secret';

const KEY = 'applock';
export const NO_PASSCODE = "Set up Face ID or a passcode in the iPhone's Settings first, then turn the app lock on.";
// Screens that need to know the moment the lock is switched (the lock's cover, for the app switcher) without waiting for
// the app to go to the background and read the keychain again.
const watchers = new Set<(on: boolean) => void>();
export function onLockChange(f: (on: boolean) => void): () => void {
  watchers.add(f);
  return () => { watchers.delete(f); };
}

export const LOCK_SAVE_FAILED = "Couldn't change the app lock just now. Try again.";

/** The switch's position (in the browser it is only shown, never enforced). */
export async function lockIsOn(): Promise<boolean> {
  return (await readSecret(KEY)) === '1';
}

export async function setLock(on: boolean): Promise<boolean> {
  if (on && !isPro()) throw new Error(NEEDS_PRO.lock);
  if (!(await writeSecret(KEY, on ? '1' : '0'))) throw new Error(LOCK_SAVE_FAILED);
  watchers.forEach(f => f(on));
  return true;
}

export async function unlock(): Promise<boolean> {
  return true;
}
