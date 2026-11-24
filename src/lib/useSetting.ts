// A saved setting as a screen shows it: read from the journal and re-read whenever any setting changes, so a screen
// that stays open never acts on an old copy (QA sweep 2026-11-24, B01: the Journal screen kept the history choice it
// read when it first opened, so "Text only" chosen in Settings still recorded the next entry).
import { useSyncExternalStore } from 'react';

import { getSetting, type HistoryMode, onSettingsChange } from './journal';

export function useSetting(k: string): string | undefined {
  return useSyncExternalStore(onSettingsChange, () => getSetting(k));
}

export function useHistoryMode(): HistoryMode | undefined {
  const v = useSetting('historyMode');
  return v === 'always' || v === 'never' || v === 'ask' ? v : undefined;
}
