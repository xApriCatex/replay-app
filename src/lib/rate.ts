// Apple's own "enjoying Replay?" rating prompt, asked only after a job went well: the share sheet for a quarter
// pack has closed, the 1st and the 3rd time. Never on first launch, never after an error, never in Replay's own
// words. iOS itself shows it at most 3 times a year and may show nothing.
import { AppState } from 'react-native';
import * as StoreReview from 'expo-store-review';

export const ASK_AT = [1, 3];

/** Call after a quarter pack was shared. `shared` is the count before this one; `save` stores the new count and returns
 *  false if the phone refused it (then nothing is asked, so the same prompt can't come back). */
export async function afterPackShared(shared: number, save: (n: number) => boolean): Promise<void> {
  const n = (Number.isInteger(shared) && shared >= 0 ? shared : 0) + 1;
  if (!save(n) || !ASK_AT.includes(n)) return;
  try {
    if (!(await StoreReview.isAvailableAsync())) return;
    await new Promise(r => setTimeout(r, 1200)); // let the share sheet finish closing first
    if (AppState.currentState !== 'active') return; // rule 43l: the person left meanwhile; never prompt in the background
    await StoreReview.requestReview();
  } catch {
    // A rating prompt is never worth an error message.
  }
}
