// Writing one entry. The text box is left to the keyboard (uncontrolled), so autocorrect, suggestions, dictation,
// paste and undo all work as they do everywhere on the phone; every change it reports is turned into one edit and
// saved straight away, together with the new text.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { attempt } from '@/components/attempt';
import { confirm } from '@/components/confirm';
import { Body } from '@/components/ui';
import { Recorder } from '@/lib/edits';
import { dropIfEmpty, forgetHistory, getEntry, recordEdit, startHistory } from '@/lib/journal';
import { F, S, themed, useC } from '@/theme';

export default function Write() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const st = useSt();
  const c = useC();
  const [entry] = useState(() => getEntry(id));
  // One recorder for the life of the screen; it carries on after the entry's last stored edit.
  const [rec] = useState(() => new Recorder(entry?.text ?? '', entry?.lastT ?? -Infinity));
  const sel = useRef({ start: entry?.text.length ?? 0, end: entry?.text.length ?? 0 });
  const [history, setHistory] = useState(!!entry?.history);
  const [empty, setEmpty] = useState(!entry?.text);

  // An entry opened and left without a word is not kept.
  useEffect(() => () => dropIfEmpty(id), [id]);

  if (!entry) {
    return <SafeAreaView style={st.screen}><Body style={{ padding: S.m }}>This entry is no longer here.</Body></SafeAreaView>;
  }

  const onChange = (next: string) => {
    const r = rec;
    // Where the cursor ends up, worked out from where it was: only a clue for changes that could sit in several places.
    const caret = sel.current.end + (next.length - r.text.length);
    const e = r.change(next, caret);
    if (e) attempt(() => recordEdit(id, e, next));
    setEmpty(!next);
  };

  const toggle = async () => {
    if (history) {
      const ok = await confirm('Turn off history for this entry?',
        'The pauses and the words you deleted so far are forgotten now. Your text stays as it is.', 'Turn off and forget');
      if (ok && attempt(() => forgetHistory(id))) setHistory(false);
    } else if (attempt(() => startHistory(id))) {
      setHistory(true);
    }
  };

  const done = () => (empty ? router.back() : router.replace(`/entry/${id}`));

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
        </View>
        <TextInput
          testID="editor"
          defaultValue={entry.text}
          onChangeText={onChange}
          onSelectionChange={ev => { sel.current = ev.nativeEvent.selection; }}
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
  bar: { flexDirection: 'row', paddingHorizontal: S.m, paddingBottom: S.s },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1,
    borderColor: c.line, backgroundColor: c.card },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pillText: { fontFamily: F.sans, fontSize: 14, fontWeight: '600', color: c.text },
  headBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  headBtnText: { fontFamily: F.sans, fontSize: 17, fontWeight: '600', color: c.link },
  editor: { flex: 1, fontFamily: F.serif, fontSize: 19, lineHeight: 28, color: c.text, paddingHorizontal: S.m, paddingTop: S.s,
    paddingBottom: S.xl, textAlignVertical: 'top' },
}));
