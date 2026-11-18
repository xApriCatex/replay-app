# Replay journal: study playbook (experimental slot 1, idea G)

Owner picked G on 2026-11-17. The idea is a journal that keeps how each entry was written: the pauses, the words
typed and deleted, the rewrites. You can then watch an entry form again. Ideas and the Codex read are in
reports/2026-11-17-experimental-ideas.md, "Round 3".

## Who has done it already, and what we take from them

- **Draftback** (a Chrome add-on for Google Docs, 2014). It replays a document's whole revision history. What
  worked: a play button and a slider over the history, the changed spot highlighted and scrolled into view, and
  a choice of speeds. Its maker found **real-speed playback more moving than a fast mechanical replay**. Storage:
  it keeps only the changes between versions, never full copies, which its maker reckoned is about 1,000 times
  smaller. It also gives each character a lasting identity, so it can show where any word came from.
- **Inkproof** (iPad, 2026). Records every keystroke and has a timeline slider. It flags big pastes. Its pitch is
  proof that a human wrote the text, not a journal. It is the nearest working rival; our difference is the journal
  and the feeling, not the replay.
- **Capture AI** (iPhone). Its listing advertises timed replay of journal writing, inside a general notes and
  recorder app. We must check what it really does before the prototype gate.
- **Poemlapse** (web, open source). Replays a poem being written, with deletions shown. It is proof that
  composition replay reads as something to watch, not just a log.
- **Inks - Private Journal** (iPhone, out since Aug 2026, 0 ratings, updated 2026-11-16; found by Codex). This is
  the closest rival: private letters to yourself, saved on the device, and "replay how the words came together",
  with stationery, stickers, app lock and a subscription. Codex also saw pause marks on its timeline. Our idea
  is therefore not new on iPhone. What is left is doing it better: faithful deletions and hesitations, plain text,
  no decoration. Before the prototype is judged, the judge compares our recording side by side with Inks's own
  store video and screenshots.
- **Pink Inkling** (iPhone) is a handwriting journal with timelapse replay, daily prompts and a yearbook. Same
  core action with a pen instead of a keyboard: a rival, not a neighbour (Codex, run 20261117-230011).
- **Foldtype** (Nov 2026) and **ClickClack** share a real-time typewriter playback of a draft. **WonderPen**
  (desktop writing app) has the best replay controls seen: stepping, recording on or off, and copying an earlier
  wording back out. **Quiet Write** (iPhone) keeps version history. Inks also advertises pause markers, shortened
  idle gaps and statistics, so those are table stakes, not ours.
- Lesson from all of these: the replay itself is not new. What has to be ours is **the journal entry as a moment worth
  re-watching**: calm, real-time, deletions visible for a breath, long pauses shown honestly but not sat through.

## Gap list: every rival feature, with a verdict (owner 2026-11-17: "whatever features it has, do ours better")

Inventory taken 2026-11-17 from each app's full store listing and release notes (iTunes lookup). Rivals: Inks (the
nearest), Pink Inkling, Inkproof, Capture AI, Foldtype, WonderPen, Day One (Apple App of the Year, the journal
standard: 119k ratings), and **Apple's own Journal app, which is free and preinstalled and sets the floor**:
several journals, formatting, inline photos, drawings, video and audio, search, bookmarks, reminders, on-device
suggestions, lock and export. My search (8 wordings, US and GB) missed Pink Inkling and WonderPen; Codex's read
(run 20261117-230011) found them and corrected the verdicts below.
Re-run this comparison at the prototype gate and before submit, and say what is still missing.

| Feature (who has it) | Verdict | How ours does it better |
|---|---|---|
| Replay how the words came together (Inks, Inkproof, Capture AI, Foldtype) | copy | Real speed with pauses collapsed and marked; deletions shown as fading ghosts; true to every edit (see recording rules) |
| Finished text first, replay on demand (Inks) | copy | Plus "watch how you wrote this" offered once after saving |
| Timeline slider (Inkproof, Draftback) | copy | Marks on the slider for long pauses, big deletions and pastes; step one edit at a time |
| Pastes stand out (Inkproof) | copy | Pasted blocks marked in replay and on the slider |
| Share the playback (Foldtype) | copy | Sharing defaults to the finished text. A replay video needs a full preview and a plain "this shows your writing history" confirmation. "Kept words only" animates just the characters that survived, because hiding ghosts alone still shows deleted words before they go |
| Saved on the device only; signing in optional (Inks) | copy | No account at all; "Data Not Collected" |
| App lock (Inks, Day One) | copy | Face ID / passcode lock, blurred in the app switcher |
| Hidden letters (Inks) | copy | Per-entry "hide"; plus "forget how I wrote this" (keeps the text, drops the history), which no rival offers |
| Local encryption (Inks), end-to-end (Day One) | copy | iOS Complete Protection on journal files and the database's side files (locked whenever the phone locks), with saving and background behaviour tested; the lock screen is access control, not storage protection. Say plainly whether iPhone backups include history |
| Prompts / Ideas (Inks, Day One) | copy | A small hand-written set, offered only when the page is empty |
| Return to exactly where you left off in a draft (Inks) | copy | The cursor and the history carry on; a gap marker shows the session break ("next day") in replay |
| Photos and drawings in an entry (Inks, Day One, Apple Journal) | copy (full build) | Photos appear in replay at the moment they were added. Not in the prototype; drawings later |
| Stationery, stickers, envelopes, stamps (Inks) | skipped | Decoration is Inks's identity; ours is plain, well-set type. Two or three carefully made page styles instead |
| Multiple pages per letter (Inks) | skipped | One scrolling page; no page limits |
| Subscription (Inks, Day One, Capture AI) | skipped | One-time Pro, house rule; core writing and replay free |
| Audio recording linked to writing (Capture AI) | later | Possible: speak and type in one entry, replayed together |
| Typewriter feel, forward-only mode (Foldtype) | later | An optional "no going back" mode is an interesting experiment, not core |
| Physical keyboard (Foldtype) | copy | Comes with the text box; tested |
| Basic formatting (Day One, Apple Journal) | copy (full build) | Bold, italic and lists only, recorded as edits like text; plain text in the prototype |
| Several journals (Day One, Apple Journal) | copy (full build) | Simple separation (for example Personal, Work), no nesting |
| Recover earlier wording (WonderPen, Quiet Write) | copy | Copy any earlier version of a sentence from the replay, without changing today's entry |
| Templates and recoverable trash (Day One) | copy | Reusable prompts you write yourself; deleted entries wait 30 days |
| Mood (Stoic, Reflectly, Journey) | copy | Optional, entered by you, one tap; never inferred |
| Answer the same question again (Stoic, guided journals) | copy | "Answer this again" shows last month's answer after you write, and both replays side by side |
| Import from another journal (Day One, Diarium) | later | Day One JSON and plain text first |
| On-device suggestions (Apple Journal) | skipped | A product choice (calm, no prompts from your phone's data), not a privacy necessity |
| Backup and export (Day One: PDF, text) | copy | Backup file you keep (with history), plus text export (without) |
| Calendar view (Day One) | copy | Plain month view of entries |
| Streaks (Day One) | skipped | Gamified; against the calm design |
| Reminders (Day One) | copy | One optional daily local notification at a time you set |
| On This Day (Day One) | copy | Weekly and monthly resurfacing from the first week ("a month ago you wrote this: watch it"), then a year ago; a year-only version gives a new user nothing |
| Search, favourites (Day One); tags | copy / later | Search and favourites in the build; tags later |
| Auto date and time (Day One) | copy | Date and time only; weather and place skipped (network and data) |
| Map, Instagram import, IFTTT, Watch, Mac, print book (Day One) | skipped | Outside a small offline iPhone journal |
| Siri Shortcuts, share-sheet import, widgets (Day One) | later | "New entry" shortcut and a widget after launch |
| AI summaries, chat about your notes (Capture AI) | skipped | House rule: no AI in the journal; the writing stays yours |

## Not found in the listings we reviewed (our own ideas; each must pass the outside judge)

"None has" is too strong a claim: these are ideas we did not find in the listings reviewed.
1. **Process marks on the finished text**, behind a toggle that is off by default. A quiet view of the finished
   entry, with faint marks where you paused long or rewrote a word. A pause can mean an interruption, not a
   hesitation, so the marks say what happened ("4 min gap"), never what it meant. Tested separately from replay.
2. **Honest entry numbers**, behind Details: "you wrote 412 words and kept 287; 14 minutes of writing over 2 hours;
   3 sittings". Active and elapsed time are kept apart. Facts, not scores. No streaks, no goals.
3. **Sittings:** an entry written over several days replays with a "next day" marker between sittings.
4. **History you agreed to:** before the first entry, one plain screen says "Replay keeps the words you delete" and
   asks you to choose (App Review rule 2.5.14 on recording user input). A quiet "History on" mark shows while
   writing, with an off switch one tap away. Settings: always, never, or ask per entry. Forget per entry removes
   every copy the app holds (edit list, full copies, caches, database remnants); the app says plainly that files
   you already exported and old phone backups are outside its reach.
5. **A replay anyone can follow:** VoiceOver steps through edits in plain words; Reduce Motion shows changes
   without animating.
6. **Time capsule (later, taste check):** seal an entry until a chosen date, with early opening allowed. FutureMe
   already does sealed letters; ours adds the replay.

Cut: **"words you took back" as an automatic list.** It magnifies what people least want seen, and it would count
autocorrect fixes as choices (Codex, run 20261117-230011).

What keeps someone writing for months is the reflection loop in the table above (resurfacing from week one,
answering the same question again, optional mood), not replay alone. Diarium already sells offline, no-account,
one-time Pro, so that positioning is not a difference by itself.

Prototype scope: write, save, replay (ghosts, pauses, slider), process marks (toggle), and the consent screen with
history on or off and forget per entry, because recording real journals without them is not allowed. Everything
marked "copy" goes into the full build, which happens only if the prototype passes the judge.

## How to record edits (the hard part)

- **Do not record keypresses.** On iPhone, autocorrect swaps whole words, a tapped suggestion inserts a word,
  paste inserts a block, and dictation inserts phrases. None of these arrive as keys. Apple's forums also report
  that `shouldChangeTextIn` sees some keyboards' changes late or not at all.
- **Record the text after every change and work out the edit by comparison.** On each `onChangeText`, compare the
  new text with the last one: the shared start, the shared end, and the replaced middle. That gives one edit
  record: `{t, at, removed, inserted}`, with `t` taken from `performance.now()`. Every input path then produces
  an honest record, whether autocorrect, a suggestion, a paste, dictation or undo, because only the result
  matters. This works in React Native's own TextInput, so the prototype needs no native code. Keep
  `onSelectionChange` for the cursor, so the replay can show the caret moving to an earlier line before an edit.
- Codex corrections (run 20261117-225407):
  - Use `onChange`, which carries an event count, and an uncontrolled input (`defaultValue`). Keep the previous
    text in a ref, updated in the same call.
  - The JavaScript timestamp is when the callback arrived, so a busy moment stretches pauses. Stress-test fast
    typing while the app is busy. If timing drifts, capture text, cursor and time together natively; this is the
    first thing to move into native code.
  - The cursor event may come before or after the text event. Treat it as a clue to where the edit happened,
    never as certain.
  - Diffs can be ambiguous: in "aaaa" to "aaaaa", the replay cannot know which "a" was added. The text is still
    right; only the caret position may be a guess.
  - Keep all positions in the same units as JavaScript strings (UTF-16). Widen every edit to whole visible
    characters, so emoji, flags and accented letters never animate as broken halves.
  - Test real undo and redo, including shake to undo.
- Japanese and Chinese typing (marked text) would create half-made records. We support English only at first,
  so we set it aside and write it down as a known limit.
- **Settled 2026-11-18 (commit 6bd850d):** React Native's `onChange` already carries the cursor read from the text
  box at the moment of the change (Fabric, iOS and Android), so each change is placed by its own cursor and saved at
  once. Six rounds of matching separate cursor reports to changes were deleted. Codex re-read 7 (run
  20261118-004015) found two cases where that cursor is not the end of the edit: iOS marked text (cursor inside a
  composition) and Android undo (cursor restored after the change). Both only shift which of several identical
  letters the replay highlights; the saved text and every replayed frame of text are the same. Verdict: known
  limit, not fixed. The fix (a native module reporting the replaced range) is out of scope until marked-text
  languages or Android ship.
- **Storage:** an entry is its final text plus an edit list. A full copy every 200 edits lets the slider jump
  quickly. Everything stays on the phone; "Data Not Collected" still needs the library audit before submit.
- **Privacy is part of the product.** Deleted words are often the most private part of a journal. Each entry
  needs "forget how I wrote this", which keeps the text and drops the history. The app gets a Face ID lock in the
  full build.

## How the replay should feel (design brief for the prototype)

- Real speed by default, with a quiet 2x and 4x. A pause longer than about 3 seconds collapses to about 1.5
  seconds and leaves a small mark ("paused 4 min"), so you see the hesitation without waiting through it.
- Deleted text stays visible for a moment in a faded, struck-through ink before it goes. That is the core
  emotional beat.
- A caret that moves like a person's. A slider showing time, with marks where large deletions happened.
- The first replay should be offered by the app, not hunted for: after saving an entry, "watch how you wrote
  this".
- Deletion ghosts sit outside the text layout, so lines never jump as words come and go, and they stay readable.
  Pause and step-by-step buttons; scrolling holds still; the screen shows both the shortened and the real
  duration. Reduce Motion shows each change without animating. VoiceOver reads the finished text, then lets the
  person step through the edits with plain descriptions, never letter by letter.
- Nothing gamified, no AI summary of the entry, no automatic list of deleted words.

## How the robot proves it (owner does not test)

The prototype is one screen to write and one to replay. The Maestro flow on GitHub's simulated iPhone:
1. Taps real keyboard keys, including Delete, for a few words, not only the bulk `inputText`.
2. Accepts a keyboard suggestion, selects a word and types over it, and pastes a sentence. Keys and suggestions
   are hit with `tapOn` by label, or by fixed position. Selecting uses `doubleTapOn` the word, or `longPressOn`
   then Select. Paste goes through iOS's own Copy and Paste menu. Maestro's `setClipboard` and `pasteText` use
   Maestro's private clipboard, not the iPhone's, so they prove the wrong path. The simulator's keyboard,
   language (English) and suggestions setting are fixed in the flow. If tapping proves unreliable, these steps
   move to Apple's XCUITest.
3. Waits between bursts so there are real pauses.
4. Saves, opens the replay, records the screen, and runs the replay at real speed and at 4x.
5. Checks against the edit list: the replayed text at each step matches what was typed, and the final text
   matches the saved text exactly. A small test reads the stored edit list and replays it in code, with unit
   tests over hard cases: autocorrect-style word swaps, emoji, paste over a selection, and undo.

The outside judge (Codex) then gets the recording and the logs and answers one question: is this worth opening
again with an ordinary entry, not just a staged dramatic one? Both kinds of entry are recorded.

Known limits the robot cannot prove: real dictation (the simulator gives text only), and how it feels with your
own words. Phased release and reviews cover those.

## Prototype done means

Both flows pass on GitHub. The edit list rebuilds every entry exactly, and so does every step in between: the
flow knows the text it expects after each burst, and the replay must show that text at that moment, within the
expected time. A matching final text alone would let a single "replace everything" edit pass. Also covered:
- fast typing while the app is busy;
- saving straight after an edit;
- quitting and reopening mid-entry, then carrying on;
- jumping backwards on the slider across a stored full copy;
- a long entry;
- "forget how I wrote this", which leaves no history the app holds (edit list, full copies, caches);
- history switched off before the first entry: nothing but the final text is ever stored;
- reopening an ordinary entry days later (clock moved forward) and carrying on, which shows a sitting marker;
- an interruption mid-entry (app sent to the background, then killed) loses no edit that reached the screen.

Each run keeps the build and version, the flow, the raw edit log and one unbroken recording. The judge answers two
questions separately: does the replay match what was written, and is an ordinary entry worth re-watching? The recording exists for an ordinary entry
and a dramatic one. A recording cannot prove people keep using it for months; phased release and reviews answer
that. Before submit: audit every library's network traffic and privacy manifest ("offline" alone does not earn
"Data Not Collected"), a privacy policy page reachable in the app, Pro restorable, and a look of our own. Codex's verdict is logged in TASKS.md. If the verdict is no, the next idea (I) goes, with the
reason logged.

Sources: jsomers.net "How I reverse engineered Google Docs" (Draftback); App Store listings for Inkproof, Capture
AI and ClickClack; github.com/jshafto/poemlapse; Apple developer forums threads 808915, 649121 and 116112 on
UITextView change tracking; React Native TextInput docs (`onChangeText`, `onSelectionChange`).

## Prototype status (2026-11-17)

Built: write, entry, replay, consent, settings; recorder, replay engine and journal storage with unit tests (59 pass,
including a real SQLite file read back after forget). Robot run: nine Maestro flows plus direct checks of the
journal file after each (`e2e/run.sh`, `e2e/check_db.py`).

Deviations from this playbook, on purpose:
- Deleted words are drawn inline, struck through and fading, not outside the text layout. Lines can shift as a
  ghost fades. Chosen because a separate layer cannot place the ghost reliably over React Native text; the outside
  judge decides on the recording whether the shift reads as wrong. If it does, the ghost moves to a fixed-height
  overlay line under the text.
- The icon in `assets/images/` is Quarterbook's, a placeholder. Replay's own icon must replace it before any build
  leaves the simulator.

Robot plan items not yet in the flows (added after the first green run): real key taps and Delete instead of
`inputText`, a keyboard suggestion, select-and-type-over, paste through iOS's own menu, 4x playback, a long entry,
background-then-kill mid-entry, clock moved forward for a sitting marker, and a check of the text at each burst.
