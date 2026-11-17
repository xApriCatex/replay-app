// Shared between the phone (pro.native.ts) and the browser preview (pro.ts). Copied from Plainbill's unlock-common.ts.

export const SKU = 'replay.pro';

export type ProState = {
  /** 'waiting': an Ask to Buy request is with the family organiser. It never unlocks anything until Apple says it was bought. */
  status: 'checking' | 'free' | 'waiting' | 'owned';
  /** The local price from the App Store. Null until it answers: no price is ever made up. */
  price: string | null;
  /** 'failed' when the App Store could not be reached or did not offer the product. */
  product: 'loading' | 'ready' | 'failed';
  busy: boolean;
  error: string | null;
};

export type RestoreResult = 'restored' | 'none' | 'failed';

/** What Pro adds, in the words the paywall and every "needs Pro" message use. */
export const PRO_FEATURES = [
  'More than one income source, each with its own quarter pack',
  'Receipt photos on your entries',
  'A mileage log at HMRC\'s flat rates',
  'A year-end PDF summary for each business',
  'Face ID or passcode lock',
] as const;

/** What stays free for everyone, said on the Pro screen. */
export const FREE_FOREVER = [
  'Logging money in and out, with every HMRC category',
  'Your first income source',
  'The quarter pack and every-entry spreadsheet',
  'Backups and restoring them',
] as const;

export const NEEDS_PRO = {
  source: 'A second income source is part of Replay Pro. Your first one, and everything already in your book, stays free.',
  receipt: 'Adding receipt photos is part of Replay Pro. Photos already on your entries stay, and you can still remove them.',
  trip: 'Adding trips to the mileage log is part of Replay Pro. Trips already in your book still count and can be changed or deleted.',
  pdf: 'The year-end PDF is part of Replay Pro. The quarter pack and the CSV stay free.',
  lock: 'The app lock is part of Replay Pro.',
} as const;

export const NO_STORE = "Couldn't reach the App Store. Check your connection and try again.";
/** Rule 42a: a copy of the app without the App Store part never unlocks; it says so instead. */
export const STORE_MISSING = "This copy of Replay can't reach the App Store, so Pro can't be bought or checked here. Everything free still works.";
export const CHECK_FAILED = "Couldn't check your Pro purchase on this phone just now. If you bought Pro, tap Restore purchase.";
export const WAITING = 'Waiting for approval. Pro unlocks as soon as the purchase is approved.';
