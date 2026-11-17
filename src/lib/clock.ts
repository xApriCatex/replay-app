// "Today" for the screens. A phone app stays open for days, so the date is re-checked by a timer just after local
// midnight and whenever the app comes back to the front (a timer can't run while the phone is asleep).
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { today } from './taxyear';

let day = today();
let timer: ReturnType<typeof setTimeout> | undefined;
let appWatch: { remove: () => void } | undefined;
const listeners = new Set<() => void>();

/** Looks at the clock again; tells the screens only when the date has really changed. */
export function recheckDay() {
  // One reading of the clock for the date and the next timer (rule 43t): midnight between two readings would keep
  // yesterday's date and set the timer for the midnight after next.
  const n = new Date();
  const now = today(n);
  if (now !== day) { day = now; listeners.forEach(l => l()); }
  schedule(n);
}

function schedule(n = new Date()) {
  if (timer) clearTimeout(timer);
  if (!listeners.size) { timer = undefined; return; }
  const midnight = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 0, 0, 1); // local time, one second past
  timer = setTimeout(recheckDay, Math.max(1000, midnight.getTime() - n.getTime()));
}

export function watchDay(l: () => void) {
  listeners.add(l);
  if (!appWatch) appWatch = AppState.addEventListener('change', s => { if (s === 'active') recheckDay(); });
  recheckDay();
  return () => {
    listeners.delete(l);
    if (!listeners.size) { appWatch?.remove(); appWatch = undefined; schedule(); }
  };
}

export const currentDay = () => day;

/** Today's date (YYYY-MM-DD, local), refreshed at midnight and on return to the app. */
export function useToday(): string {
  return useSyncExternalStore(watchDay, currentDay, currentDay);
}
