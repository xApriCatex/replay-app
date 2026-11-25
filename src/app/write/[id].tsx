// Writing one entry. The text box is left to the keyboard (uncontrolled), so autocorrect, suggestions, dictation,
// paste and undo all work as they do everywhere on the phone; every change it reports is turned into one edit and
// saved straight away, together with the new text (lib/writer.ts: a failed save is kept and retried in order).
import { router, Stack, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { attempt } from '@/components/attempt';
import { confirm, notify } from '@/components/confirm';
import { Body } from '@/components/ui';
import { type Edit, Recorder } from '@/lib/edits';
import { dropIfEmpty, forgetHistory, getEntry, isBlank, recordEdit, startHistory } from '@/lib/journal';
import { type Sel, Writer } from '@/lib/writer';
import { F, S, themed, useC } from '@/theme';

export default function Write() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const st = useSt();
  const c = useC();
  const [entry] = useState(() => getEntry(id));
  // One recorder for the life of the screen; it carries on after the entry's last stored edit.
  const [writer] = useState(() => {
    const at = entry?.text.length ?? 0;
    const save = (e: Edit, text: string, wall: number) => recordEdit(id, e, text, wall); // save-checked: the Writer keeps a failed save, retries it and report() says so
    return new Writer(new Recorder(entry?.text ?? '', entry?.lastT ?? -Infinity, undefined, entry?.lastWall ?? 0), save,
      { start: at, end: at });
  });
  const [history, setHistory] = useState(!!entry?.history);
  const [empty, setEmpty] = useState(!entry?.text);
  const [unsaved, setUnsaved] = useState(false); // a save failed and is waiting to be tried again
  const [dirty, setDirty] = useState(false); // anything on screen not yet in the journal
  const [exit, setExit] = useState<null | (() => void)>(null);
  const failing = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  /**
   * Shows how the last save went: says so once when saving starts failing, and keeps trying every few seconds until
   * it works. True when everything is saved.
   */
  const report = useCallback(function report(err: unknown): boolean {
    clearTimeout(timer.current);
    timer.current = undefined;
    if (err && !failing.current) {
      notify("Couldn't save", `${(err as Error).message ?? err}. Your words are still on screen and are saved as soon as the phone lets Replay write again.`);
    }
    failing.current = !!err;
    setUnsaved(!!err);
    setDirty(writer.unsaved > 0);
    if (writer.unsaved) timer.current = setTimeout(() => report(writer.flush()), 3000);
    return !err && !writer.unsaved;
  }, [writer]);
  const commit = useCallback(() => report(writer.flush()), [report, writer]);
  /** The user chose to leave without the changes that could not be saved: they are dropped, never saved on the way out. */
  const abandon = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    writer.discard();
  }, [writer]);

  // Back button, swipe back or Done: everything is saved first; if it cannot be, the user is asked before losing it.
  const release = usePreventRemove(dirty && !exit, ({ repeat }) => {
    if (commit()) { setExit(() => repeat); return; }
    void confirm('Your last changes are not saved', 'Replay could not write them to the phone. If you leave now they are lost.',
      'Leave without saving').then(ok => { if (ok) { abandon(); setExit(() => repeat); } });
  });
  useEffect(() => { exit?.(); }, [exit]);

  // Leaving saves what is left; an entry opened and left without a word is not kept.
  useEffect(() => () => {
    clearTimeout(timer.current);
    writer.flush();
    // Nothing to tell anyone if this fails while the screen is going: the entry is only an empty one left behind.
    try { dropIfEmpty(id); } catch { /* save-checked: tidy-up on leaving */ }
  }, [id, writer]);

  if (!entry) {
    return <SafeAreaView style={st.screen}><Body style={{ padding: S.m }}>This entry is no longer here.</Body></SafeAreaView>;
  }

  // The text box sends the new text and the cursor right after the change together; both are saved at once.
  const onChange = (next: string, sel?: Sel) => {
    const err = writer.change(next, sel);
    setEmpty(!next);
    if (err || failing.current) report(err);
  };

  const toggle = async () => {
    if (!commit()) return; // history starts or stops at the saved text, so the text must be saved first
    if (history) {
      const ok = await confirm('Turn off history for this entry?',
        'The pauses and the words you deleted so far are forgotten now. Your text stays as it is.', 'Turn off and forget');
      if (ok && attempt(() => forgetHistory(id))) setHistory(false);
    } else if (attempt(() => startHistory(id))) {
      setHistory(true);
    }
  };

  const done = async () => {
    if (!commit()) {
      if (!(await confirm('Your last changes are not saved',
        'Replay could not write them to the phone. If you leave now they are lost.', 'Leave without saving'))) return;
      abandon();
    }
    release();
    // Only an entry with nothing in it goes back to the journal; one whose text was erased still has its history and
    // opens on its own page (QA sweep 2026-11-24, B06). dismissTo goes back to that page when it is already open
    // underneath, so Continue then Done never stacks a second copy of it (B15).
    // If the journal cannot be read, the screen decides: an erased entry with history is not blank (Codex re-read
    // 2026-11-24, 7).
    let blank = empty && !(history && ((entry?.edits ?? 0) > 0 || writer.made > 0));
    try { const e = getEntry(id); blank = !e || isBlank(e); } catch { /* the journal could not be read: go by the screen */ }
    if (blank) router.dismissTo('/'); else router.dismissTo(`/entry/${id}`);
  };

  return (
    <SafeAreaView style={st.screen} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{
        headerRight: () => (
          <Pressable onPress={done} accessibilityRole="button" accessibilityLabel="Done" testID="done" hitSlop={12} style={st.headBtn}>
            <Text style={st.headBtnText}>Done</Text>
          </Pressable>
        ),
      }} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={100}>
        <View style={st.bar}>
          <Pressable onPress={toggle} accessibilityRole="switch" accessibilityState={{ checked: history }} aria-checked={history}
            accessibilityLabel={history ? 'History on' : 'History off'}
            accessibilityHint={history ? 'Turns off writing history for this entry and forgets it' : 'Starts keeping writing history from here'}
            testID="history-toggle" style={[st.pill, history && { borderColor: c.accent }]}>
            <View style={[st.dot, { backgroundColor: history ? c.ghost : c.line }]} />
            <Text style={st.pillText}>{history ? 'History on' : 'History off'}</Text>
          </Pressable>
          {unsaved ? <Text style={st.unsaved} accessibilityLiveRegion="polite" testID="not-saved">Not saved yet</Text> : null}
        </View>
        <TextInput
          testID="editor"
          defaultValue={entry.text}
          onChange={ev => onChange(ev.nativeEvent.text, ev.nativeEvent.selection)}
          onSelectionChange={ev => writer.select(ev.nativeEvent.selection)}
          multiline
          autoFocus
          scrollEnabled
          placeholder="Write anything."
          placeholderTextColor={c.faint}
          keyboardAppearance={c.scheme}
          accessibilityLabel="Entry text"
          style={st.editor}
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const useSt = themed(c => StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.bg },
  bar: { flexDirection: 'row', alignItems: 'center', gap: S.s, paddingHorizontal: S.m, paddingBottom: S.s },
  unsaved: { fontFamily: F.sans, fontSize: 14, fontWeight: '600', color: c.danger },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1,
    borderColor: c.line, backgroundColor: c.card },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pillText: { fontFamily: F.sans, fontSize: 14, fontWeight: '600', color: c.text },
  headBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  headBtnText: { fontFamily: F.sans, fontSize: 17, fontWeight: '600', color: c.link },
  editor: { flex: 1, fontFamily: F.serif, fontSize: 19, lineHeight: 28, color: c.text, paddingHorizontal: S.m, paddingTop: S.s,
    paddingBottom: S.xl, textAlignVertical: 'top' },
}));
