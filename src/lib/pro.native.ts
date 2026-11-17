// Replay Pro on the phone: one non-consumable purchase through Apple's own sheet (StoreKit 2). No account, no server.
// Assembled from Plainbill's unlock.native.ts (rules 40a-40d, 41b, 42w, 40z) with Dimroom's "store missing" message.
// The phone remembers the purchase in the keychain so Pro works offline from the first frame; StoreKit is the truth.
import type * as IAP from 'expo-iap';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { CHECK_FAILED, NO_STORE, type ProState, type RestoreResult, SKU, STORE_MISSING, WAITING } from './pro-common';
import { readSecret, writeSecret } from './secret';

export { FREE_FOREVER, NEEDS_PRO, PRO_FEATURES, type ProState, type RestoreResult, SKU } from './pro-common';

let iap: typeof IAP | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  iap = require('expo-iap');
} catch {}

const CACHE_KEY = 'pro';
let state: ProState = { status: 'checking', price: null, product: 'loading', busy: false, error: null };
const listeners = new Set<() => void>();

function set(next: Partial<ProState>) {
  state = { ...state, ...next };
  listeners.forEach(l => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function usePro() {
  const s = useSyncExternalStore(subscribe, () => state, () => state);
  return { ...s, pro: s.status === 'owned' };
}

/** Tests only: the current state without React. */
export const _state = () => state;

/** Whether this phone has Pro right now. Only 'owned' counts: checking, waiting for approval or no store are all "not yet". */
export function isPro() {
  return state.status === 'owned';
}

function grant() {
  changes++;
  set({ status: 'owned', busy: false, error: null });
  void writeSecret(CACHE_KEY, '1');
}

/** Ask to Buy: the request is with the family organiser. Nothing unlocks until Apple reports the purchase itself. */
function waiting() {
  if (state.status === 'owned') return;
  set({ status: 'waiting', busy: false, error: WAITING });
}

const isPending = (code: unknown) => !!iap && (code === iap.ErrorCode.DeferredPayment || code === iap.ErrorCode.Pending);

/** Asks StoreKit whether this Apple account owns Pro. True/false, or null when StoreKit could not answer. */
async function owns(): Promise<boolean | null> {
  if (!iap) return null;
  try {
    const owned = (await iap.getAvailablePurchases({ onlyIncludeActiveItemsIOS: true }))
      .filter(p => p.productId === SKU && p.purchaseState !== 'pending');
    // A purchase whose finish failed earlier is finished here; finishing one twice is harmless.
    for (const p of owned) void iap.finishTransaction({ purchase: p, isConsumable: false }).catch(() => undefined);
    return owned.length > 0;
  } catch {
    return null;
  }
}

// Bumped by every paid-access change and every new check (purchase, restore, refresh). An "owned" answer from any
// check always counts: StoreKit saying the account owns it is never wrong in that direction. A "not owned" answer
// (how a refund or revoked family share shows) counts only if nothing changed since that check started, so a late
// or overlapping "not owned" never undoes a newer "owned" (APP-CHECKLIST rule 41b).
let changes = 0;
// Rule 40b: the keychain could not be read at launch, so "nothing remembered" is not known to be true.
let keychainFailed = false;
// Rule 42a: the store module loaded but its native half refused the first call (the listeners). That is a build without
// the App Store part, so it never unlocks, not even from a remembered purchase. A store that is merely offline is not this.
let nativeBroken = false;

export async function refresh() {
  const seen = ++changes;
  if (!(await connect())) {
    if (state.status === 'checking') set({ status: 'free' });
    if (!iap || nativeBroken) {
      // Only this phone's view changes: the remembered purchase stays in the keychain for a proper build.
      if (state.status === 'owned') { changes++; set({ status: 'free' }); }
      set({ error: STORE_MISSING });
    }
    else if (keychainFailed && state.status !== 'owned') set({ error: CHECK_FAILED });
    return;
  }
  const yes = await owns();
  if (yes) return grant();
  if (seen !== changes) return;
  // Ask to Buy declined (or left to lapse): Apple answered "not owned", so the wait is over and Buy works again.
  if (yes === false && state.status === 'waiting') return set({ status: 'free', error: null });
  if (yes === false && state.status === 'owned') {
    // A refund or revoked family share removes it from the list: only then do we lock again.
    changes++;
    set({ status: 'free' });
    void writeSecret(CACHE_KEY, '0');
  } else if (state.status === 'checking') set({ status: 'free', error: yes === null && keychainFailed ? CHECK_FAILED : state.error });
}

// One shared connection attempt: buy, restore and the price all wait for it. A failed attempt can be retried.
let connecting: Promise<boolean> | null = null;
let listening = false;

/** Registers the store listeners once. False when the store module refused them (its native half is missing). */
function listen(kit: typeof IAP): boolean {
  if (listening) return true;
  // Rule 42w: if the second listener fails after the first took, the first is taken back, so each retry starts clean
  // instead of adding another purchase listener (one purchase would then be handled twice).
  let bought: { remove(): void } | undefined;
  try {
    bought = kit.purchaseUpdatedListener(async p => {
      if (p.productId !== SKU) return;
      if (p.purchaseState === 'pending') return waiting();
      grant();
      try {
        await kit.finishTransaction({ purchase: p, isConsumable: false });
      } catch {}
    });
    kit.purchaseErrorListener(e => {
      if (isPending(e.code)) return waiting();
      set({ busy: false, error: e.code === kit.ErrorCode.UserCancelled ? null : e.message || NO_STORE });
    });
  } catch {
    try {
      bought?.remove();
    } catch {}
    nativeBroken = true;
    return false;
  }
  listening = true;
  // Rule 40z: a purchase approved, refunded or restored elsewhere shows when the app comes back to the front.
  AppState.addEventListener('change', s => {
    if (s === 'active') void refresh();
  });
  return true;
}

function connect(): Promise<boolean> {
  const kit = iap;
  if (!kit) return Promise.resolve(false);
  if (!connecting) {
    const attempt = (async () => {
      try {
        // A store that refuses its listeners counts as no store (never a connection that stays broken for good).
        return listen(kit) && (await kit.initConnection()) !== false;
      } catch {
        return false;
      }
    })();
    connecting = attempt;
    // A failed connection is not remembered: the next tap tries again. Forgotten only once it is stored, since a
    // failure with nothing to wait for finishes before the line above runs.
    void attempt.then(ok => {
      if (!ok && connecting === attempt) connecting = null;
    });
  }
  return connecting;
}

let startedOnce = false;
export async function startPro() {
  if (startedOnce) return;
  startedOnce = true;
  const seen = changes;
  // The remembered answer only fills the gap before the first check; anything newer wins.
  const cached = await readSecret(CACHE_KEY);
  keychainFailed = cached === undefined;
  // Rule 42a: a copy of the app built without the App Store part never unlocks, not even from a remembered purchase.
  if (cached === '1' && seen === changes && iap) set({ status: 'owned' });
  await refresh();
  await loadPrice();
}

export async function loadPrice() {
  if (state.price) return;
  set({ product: 'loading' });
  if (!(await connect()) || !iap) {
    set({ product: 'failed' });
    return;
  }
  try {
    const found = ((await iap.fetchProducts({ skus: [SKU], type: 'in-app' })) ?? []) as { id: string; displayPrice: string }[];
    const p = found.find(f => f.id === SKU);
    set(p ? { price: p.displayPrice, product: 'ready' } : { product: 'failed' });
  } catch {
    set({ product: 'failed' });
  }
}

export async function buy() {
  if (state.busy) return;
  set({ busy: true, error: null });
  if (!(await connect()) || !iap) {
    set({ busy: false, error: iap && !nativeBroken ? NO_STORE : STORE_MISSING });
    return;
  }
  // Rule 43l: the tap is acted on only if it still holds now: Pro not already on (a restore landed meanwhile) and the
  // person still in the app, so Apple's sheet never opens behind them.
  if (isPro() || AppState.currentState !== 'active') {
    set({ busy: false });
    return;
  }
  try {
    await iap.requestPurchase({ request: { apple: { sku: SKU } }, type: 'in-app' });
  } catch (e) {
    // Usually also reported by purchaseErrorListener; handled here too so a failure is never silent.
    const err = e as { code?: string; message?: string };
    if (isPending(err?.code)) return waiting();
    if (state.status !== 'owned') {
      set({ busy: false, error: err?.code === iap.ErrorCode.UserCancelled ? null : err?.message || NO_STORE });
    }
  }
}

/** Restore: asks Apple to sync this account's purchases, then checks again. */
let restoring: Promise<RestoreResult> | null = null;
export function restore(): Promise<RestoreResult> {
  // A second tap while the first is still asking Apple gets the same answer, never a false "none found".
  if (!restoring) restoring = doRestore().finally(() => (restoring = null));
  return restoring;
}

async function doRestore(): Promise<RestoreResult> {
  set({ busy: true, error: null });
  try {
    const seen = ++changes;
    if (!(await connect()) || !iap) {
      if (!iap || nativeBroken) set({ error: STORE_MISSING });
      return 'failed';
    }
    let synced = true;
    try {
      await iap.restorePurchases();
    } catch {
      synced = false;
    }
    const yes = await owns();
    if (yes) {
      grant();
      return 'restored';
    }
    // A newer change came in meanwhile (a purchase, say): report what is true now.
    if (seen !== changes && isPro()) return 'restored';
    // Only say "none found" when Apple actually answered; that answer also ends an Ask to Buy wait that was declined.
    if (yes === false && synced && state.status === 'waiting' && seen === changes) set({ status: 'free', error: null });
    return yes === false && synced ? 'none' : 'failed';
  } finally {
    set({ busy: false });
  }
}

export function clearError() {
  set({ error: null });
}
