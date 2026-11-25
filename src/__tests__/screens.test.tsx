// The real screens, driven through Expo Router's own test router over a real SQLite journal (Node's), so each finding
// of the 2026-11-24 QA sweep is checked where the writer meets it, not only in the helpers underneath.
import { router, Stack } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { render } from '@testing-library/react-native';
import { AccessibilityInfo, Alert, AppState, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ErrorBoundary } from '../app/_layout';

import { Button } from '@/components/ui';
import { Recorder } from '@/lib/edits';
import { createEntry, getEntry, listEntries, loadEdits, openDb, recordEdit, setSetting } from '@/lib/journal';
import { nodeDb, type TestDb, tempFile } from '@/testing/nodeDb';

/* eslint-disable @typescript-eslint/no-require-imports -- the route files are loaded the way the router loads them */
// Loaded once, up front: loading them is the slow part, and it must not count against a test's time.
const screens = {
  _layout: () => <Stack />,
  index: require('../app/index').default,
  settings: require('../app/settings').default,
  welcome: require('../app/welcome').default,
  'write/[id]': require('../app/write/[id]').default,
  'entry/[id]': require('../app/entry/[id]').default,
  'replay/[id]': require('../app/replay/[id]').default,
};
const routes = () => screens;
/* eslint-enable @typescript-eslint/no-require-imports */

// The first render loads the whole router, which takes a while on a cold cache.
jest.setTimeout(Number(process.env.SCREEN_TIMEOUT ?? 300_000));

let db: TestDb;
/** Which alert button the "user" presses next (by its text); every alert shown is kept. */
let answer: string | undefined;
let alerts: { title?: string | null; message?: string | null }[];
beforeEach(() => {
  db = nodeDb(tempFile());
  openDb(db);
  answer = undefined;
  alerts = [];
  jest.spyOn(Alert, 'alert').mockImplementation((title, message, buttons) => {
    alerts.push({ title, message });
    buttons?.find(b => b.text === answer)?.onPress?.();
  });
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
});
afterEach(() => { jest.restoreAllMocks(); db.close(); });

function typeInto(text: string) {
  return fireEvent(screen.getByTestId('editor'), 'change', { nativeEvent: { text, selection: { start: text.length, end: text.length } } });
}
// renderRouter turns on jest's fake timers, so waiting uses the real setImmediate, taken before it does: it lets every
// promise already settled (the accessibility answers, a confirm) run without moving the fake clock.
const realImmediate = setImmediate;
const flush = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise(r => realImmediate(r)); });

/** An entry with history, written through the real recorder. */
function written(steps: string[], history = true, created?: number) {
  const id = createEntry(history, created);
  const r = new Recorder('');
  let t = 1000;
  for (const s of steps) { const e = r.change(s, undefined, t += 100); if (e) recordEdit(id, e, s); }
  return id;
}

describe('B01: the history choice for new entries is the saved one, at the moment of the tap', () => {
  test.each([['always', 'never', 0], ['never', 'always', 1]] as const)('%s, then %s saved elsewhere', async (from, to, want) => {
    setSetting('historyMode', from);
    await renderRouter(routes(), { initialUrl: '/' });
    // The Journal screen stays mounted while the setting changes underneath it (Settings, or any other path).
    await act(async () => { setSetting('historyMode', to); });
    await fireEvent.press(screen.getByTestId('new-entry'));
    expect(listEntries()[0].history).toBe(want);
  });
  test('switching to Ask each time asks before recording', async () => {
    setSetting('historyMode', 'always');
    await renderRouter(routes(), { initialUrl: '/' });
    await act(async () => { setSetting('historyMode', 'ask'); });
    await fireEvent.press(screen.getByTestId('new-entry'));
    expect(listEntries()).toEqual([]);
    expect(screen.getByTestId('ask-keep')).toBeTruthy();
  });
});

describe('B04: a refused save on Welcome or New entry says so and stays put', () => {
  test('welcome', async () => {
    db.raw.exec('PRAGMA query_only = ON');
    const r = await renderRouter(routes(), { initialUrl: '/welcome' });
    await fireEvent.press(screen.getByTestId('consent-always'));
    expect(alerts.map(a => a.title)).toContain("Couldn't save");
    expect(r.getPathname()).toBe('/welcome');
  });
  test('new entry', async () => {
    setSetting('historyMode', 'always');
    db.raw.exec('PRAGMA query_only = ON');
    const r = await renderRouter(routes(), { initialUrl: '/' });
    await fireEvent.press(screen.getByTestId('new-entry'));
    expect(alerts.map(a => a.title)).toContain("Couldn't save");
    expect(r.getPathname()).toBe('/');
  });
});

describe('B05: Forget all and Delete everything finish whole or not at all', () => {
  function two() {
    setSetting('historyMode', 'always');
    // a is the older, so it comes last in the journal's order: a one-by-one loop changes b before a refuses
    const a = written(['a', 'ab'], true, 1_000);
    const b = written(['b', 'bc'], true, 2_000);
    return { a, b };
  }
  test('forget all', async () => {
    const { a, b } = two();
    db.raw.exec(`CREATE TRIGGER refuse BEFORE UPDATE ON entries WHEN OLD.id = '${a}' BEGIN SELECT RAISE(ABORT, 'injected'); END;`);
    answer = 'Forget all';
    await renderRouter(routes(), { initialUrl: '/settings' });
    await fireEvent.press(screen.getByText('Forget all writing history'));
    await flush();
    expect(alerts.map(x => x.title)).toContain("Couldn't save");
    expect(loadEdits(a).length).toBe(2);
    expect(loadEdits(b).length).toBe(2); // nothing changed, not half
    expect(getEntry(b)!.history).toBe(1);
  });
  test('delete everything', async () => {
    const { a, b } = two();
    db.raw.exec(`CREATE TRIGGER refuse BEFORE DELETE ON entries WHEN OLD.id = '${a}' BEGIN SELECT RAISE(ABORT, 'injected'); END;`);
    answer = 'Delete everything';
    await renderRouter(routes(), { initialUrl: '/settings' });
    await fireEvent.press(screen.getByText('Delete everything'));
    await flush();
    expect(alerts.map(x => x.title)).toContain("Couldn't save");
    expect(listEntries().map(e => e.id).sort()).toEqual([a, b].sort());
  });
});

describe('B06: an entry whose text was all erased still opens on its replay', () => {
  test('the row opens the entry page, not the editor', async () => {
    setSetting('historyMode', 'always');
    const id = written(['x', '']);
    const r = await renderRouter(routes(), { initialUrl: '/' });
    await fireEvent.press(screen.getByTestId(`entry-${id}`));
    expect(r.getPathname()).toBe(`/entry/${id}`);
    expect(screen.getByTestId('watch')).toBeTruthy();
  });
  test('Done after erasing everything (with history) goes to the entry page', async () => {
    setSetting('historyMode', 'always');
    const r = await renderRouter(routes(), { initialUrl: '/' });
    await fireEvent.press(screen.getByTestId('new-entry'));
    await typeInto('x');
    await typeInto('');
    await fireEvent.press(screen.getByTestId('done'));
    await flush();
    expect(r.getPathname()).toMatch(/^\/entry\//);
  });
});

describe('B15: Continue writing then Done returns to the one entry page', () => {
  test('no second copy of the entry under it', async () => {
    setSetting('historyMode', 'always');
    const id = written(['hi']);
    const r = await renderRouter(routes(), { initialUrl: '/' });
    await fireEvent.press(screen.getByTestId(`entry-${id}`));
    await fireEvent.press(screen.getByTestId('continue'));
    await typeInto('hi!');
    await fireEvent.press(screen.getByTestId('done'));
    await flush();
    const st = r.getRouterState()!;
    const names = (st.routes[0].state ?? st).routes.map(x => x.name);
    expect(names).toEqual(['index', 'entry/[id]']);
  });
});

describe('B07: a failed history read is a read error with Try again, never "no history"', () => {
  test('replay', async () => {
    const id = written(['a', 'ab']);
    const get = db.getAllSync.bind(db);
    let refuse = true;
    db.getAllSync = ((sql: string, p?: (string | number | null)[]) => {
      if (refuse && /FROM edits/.test(sql)) throw new Error('disk I/O error');
      return get(sql, p);
    }) as typeof db.getAllSync;
    await renderRouter(routes(), { initialUrl: `/replay/${id}` });
    expect(screen.queryByText(/no writing history/)).toBeNull();
    expect(screen.getByText(/could not be read/)).toBeTruthy();
    refuse = false;
    await fireEvent.press(screen.getByText('Try again'));
    expect(screen.getByTestId('scrubber')).toBeTruthy();
  });
});

describe('B09 and B11: replay never starts by itself when it should not', () => {
  test('VoiceOver on and the Reduce Motion query failing: opens finished, paused', async () => {
    (AccessibilityInfo.isScreenReaderEnabled as jest.Mock).mockResolvedValue(true);
    (AccessibilityInfo.isReduceMotionEnabled as jest.Mock).mockRejectedValue(new Error('no'));
    const id = written(['a', 'ab']);
    await renderRouter(routes(), { initialUrl: `/replay/${id}` });
    await flush();
    expect(screen.getByTestId('play').props.accessibilityLabel).not.toBe('Pause');
    expect(screen.getByText('Step 2 of 2.', { exact: false })).toBeTruthy();
  });
  test('neither preference known: waits for Play', async () => {
    (AccessibilityInfo.isScreenReaderEnabled as jest.Mock).mockRejectedValue(new Error('no'));
    (AccessibilityInfo.isReduceMotionEnabled as jest.Mock).mockRejectedValue(new Error('no'));
    const id = written(['a', 'ab']);
    await renderRouter(routes(), { initialUrl: `/replay/${id}` });
    await flush();
    expect(screen.getByTestId('play').props.accessibilityLabel).toBe('Play');
  });
  test('left for the background before the preferences came back: stays paused', async () => {
    let release!: () => void;
    const later = new Promise<boolean>(r => { release = () => r(false); });
    (AccessibilityInfo.isScreenReaderEnabled as jest.Mock).mockReturnValue(later);
    (AccessibilityInfo.isReduceMotionEnabled as jest.Mock).mockReturnValue(later);
    let onChange: ((s: string) => void) | undefined;
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_t, fn) => {
      onChange = fn as (s: string) => void;
      return { remove: () => {} } as ReturnType<typeof AppState.addEventListener>;
    });
    const id = written(['a', 'ab']);
    await renderRouter(routes(), { initialUrl: `/replay/${id}` });
    await act(async () => { onChange?.('background'); });
    await act(async () => { release(); await later; });
    await flush();
    expect(screen.getByTestId('play').props.accessibilityLabel).toBe('Play');
  });
});

describe('B13 and B14: the slider marks pastes and big cuts; the clock says it is playback time', () => {
  test('ticks and wording', async () => {
    (AccessibilityInfo.isReduceMotionEnabled as jest.Mock).mockResolvedValue(true); // opens still, so nothing plays
    const paste = 'twenty characters!!!';
    const id = written(['I ', `I ${paste}`, 'I ']);
    await renderRouter(routes(), { initialUrl: `/replay/${id}` });
    await flush();
    expect(screen.getAllByTestId(/^tick-/).map(t => t.props.testID).sort()).toEqual(['tick-block', 'tick-cut']);
    expect(screen.queryByText(/is the real time/)).toBeNull();
    expect(screen.getByText('Playback')).toBeTruthy();
  });
});

describe('B12: a tap guard that a clock set back cannot stretch', () => {
  test('a button takes the next tap after the phone clock went back an hour, and still drops a double tap', async () => {
    const wall = jest.spyOn(Date, 'now').mockReturnValue(86_400_000);
    const mono = jest.spyOn(performance, 'now').mockReturnValue(10_000);
    const pressed = jest.fn();
    await render(<Button label="Save" onPress={pressed} testID="b" />);
    await fireEvent.press(screen.getByTestId('b'));
    wall.mockReturnValue(82_800_000); // the clock was set back an hour
    mono.mockReturnValue(12_000); // two real seconds later
    await fireEvent.press(screen.getByTestId('b'));
    mono.mockReturnValue(12_100); // a double tap
    await fireEvent.press(screen.getByTestId('b'));
    expect(pressed).toHaveBeenCalledTimes(2);
  });
});

// The outside re-read of these fixes (Codex, round 2): each test here failed on the first round's code.
describe('re-read 2: "Leave without saving" leaves the unsaved words out, even when the phone can write again', () => {
  /** The user answers "Leave without saving"; the phone lets writes through again while the question is up. */
  function leaveAndUnblock() {
    (Alert.alert as jest.Mock).mockImplementation((title, message, buttons) => {
      alerts.push({ title, message });
      const leave = (buttons as { text?: string; onPress?: () => void }[] | undefined)?.find(b => b.text === 'Leave without saving');
      if (leave) { db.raw.exec('PRAGMA query_only = OFF'); leave.onPress?.(); }
    });
  }
  test('Done', async () => {
    setSetting('historyMode', 'always');
    const id = written(['hi']);
    const r = await renderRouter(routes(), { initialUrl: `/write/${id}` });
    db.raw.exec('PRAGMA query_only = ON');
    leaveAndUnblock();
    await typeInto('hi there');
    await fireEvent.press(screen.getByTestId('done'));
    await flush();
    r.unmount();
    expect(getEntry(id)!.text).toBe('hi');
    expect(loadEdits(id)).toHaveLength(1);
  });
  test('Back', async () => {
    setSetting('historyMode', 'always');
    const id = written(['hi']);
    const r = await renderRouter(routes(), { initialUrl: '/' });
    await fireEvent.press(screen.getByTestId(`entry-${id}`));
    await fireEvent.press(screen.getByTestId('continue'));
    db.raw.exec('PRAGMA query_only = ON');
    leaveAndUnblock();
    await typeInto('hi there');
    await act(async () => { router.back(); });
    await flush();
    r.unmount();
    expect(alerts.map(a => a.title)).toContain('Your last changes are not saved');
    expect(getEntry(id)!.text).toBe('hi');
  });
});

test('re-read 7: Done after erasing a history entry goes to its page even when the journal cannot be read then', async () => {
  setSetting('historyMode', 'always');
  const r = await renderRouter(routes(), { initialUrl: '/' });
  await fireEvent.press(screen.getByTestId('new-entry'));
  await typeInto('x');
  await typeInto('');
  const get = db.getFirstSync.bind(db);
  db.getFirstSync = ((sql: string, p?: (string | number | null)[]) => {
    if (/SELECT \* FROM entries/.test(sql)) throw new Error('disk I/O error');
    return get(sql, p);
  }) as typeof db.getFirstSync;
  await fireEvent.press(screen.getByTestId('done'));
  await flush();
  db.getFirstSync = get;
  expect(r.getPathname()).toMatch(/^\/entry\//);
});

describe('re-read 5: a replay starts by itself only while the app is in front', () => {
  const was = Object.getOwnPropertyDescriptor(AppState, 'currentState')!;
  afterEach(() => { Object.defineProperty(AppState, 'currentState', was); });
  test.each([['active', 'Pause'], ['inactive', 'Play'], ['background', 'Play']])('%s: the button says %s', async (state, label) => {
    Object.defineProperty(AppState, 'currentState', { value: state, configurable: true, writable: true });
    const id = written(['a', 'ab']);
    await renderRouter(routes(), { initialUrl: `/replay/${id}` });
    await flush();
    expect(screen.getByTestId('play').props.accessibilityLabel).toBe(label);
  });
});

test('re-read 12: a pasted block and a cut at the same moment show two separate ticks', async () => {
  (AccessibilityInfo.isReduceMotionEnabled as jest.Mock).mockResolvedValue(true);
  // The last edit takes out a pasted block and puts another in its place: a cut and a block at one moment.
  const id = written(['I ', 'I twenty characters!!!', 'I ##########################']);
  await renderRouter(routes(), { initialUrl: `/replay/${id}` });
  await flush();
  const box = (t: { props: Record<string, unknown> }) => {
    const s = StyleSheet.flatten(t.props.style as never) as Record<string, unknown>;
    return [s.left, s.top, s.height];
  };
  const cut = box(screen.getByTestId('tick-cut'));
  expect(screen.getAllByTestId('tick-block').map(box)).not.toContainEqual(cut);
});

test('re-read 6: the screen shown after a crash does not claim nothing was changed', async () => {
  await render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <ErrorBoundary error={new Error('boom')} retry={async () => {}} />
  </SafeAreaProvider>);
  expect(screen.queryByText(/has been changed|stay as they were/)).toBeNull();
  expect(screen.getByText(/saved entries are kept/)).toBeTruthy();
});

test('re-read 15: one entry is spoken of in the singular in Delete everything', async () => {
  setSetting('historyMode', 'always');
  written(['a']);
  answer = 'Cancel';
  await renderRouter(routes(), { initialUrl: '/settings' });
  await fireEvent.press(screen.getByText('Delete everything'));
  await flush();
  expect(alerts.map(a => a.message)).toContain('The 1 entry and its history are removed from this phone for good.');
});
