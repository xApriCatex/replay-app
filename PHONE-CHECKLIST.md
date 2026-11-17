# iPhone checks for Replay

Things only a real iPhone can show. Open the app in Expo Go by scanning `phone-qr.png` with the iPhone camera (same Wi-Fi as the PC).
Tell Claude what looked wrong or felt slow (a screenshot helps).

## Slice 1 (10 minutes)
- [ ] First run: the welcome screen, then name your first income source. Lands on the Quarter screen with the next HMRC date.
- [ ] Add a sale: Money in, type the amount, "Who paid?", Save. The bar says what was saved.
- [ ] Add a cost without choosing a category: Save asks "What was it for?", pick one, and it saves straight away.
- [ ] Add the same cost again: tap it in the row of recent items, type the amount, Save. Three taps; the category is already right.
- [ ] Try "Yesterday" and "Other date" on an entry.
- [ ] Settings > Income sources: add a rental property. Add a rent payment to it.
- [ ] Entries: tap an entry, change the amount, save. Delete one, then tap Undo.
- [ ] Export > Share quarter pack: save it to Files, open it (Numbers or Excel). Every HMRC category is there with "to date" columns.
- [ ] Settings > Save a backup, then Restore from a backup: everything comes back.
- [ ] Close Expo Go fully and reopen: everything is still there.

## Now and then
- [ ] Dark mode (Control Centre or Settings > Display): every screen is readable.
- [ ] Largest text size (Settings > Accessibility > Display & Text Size > Larger Text, slider to the end): nothing cut off or overlapping.
- [ ] VoiceOver on: every button says what it does; amounts read as "money in" or "money out".
- [ ] Airplane mode: everything still works (nothing needs the internet).

## Only a phone can show these (the web tests cover the rest)
- [ ] Share sheet: Export > Share quarter pack, Share all entries, and Settings > Save a backup each open the iPhone share sheet with a file that has a sensible name (e.g. `Plumbing-quarter-pack-2026-27.csv`). Save to Files, AirDrop it to the PC, and email it to yourself; each arrives whole. Cancel the sheet: nothing breaks and no message says it was sent.
- [ ] File picker: Restore from a backup opens Files. Cancel: nothing happens, no message. Pick the backup you just saved: it asks first with the number of entries, then says how many came back. Pick a photo or a .csv: it says it isn't a Replay backup and nothing changes. Pick an empty file: the same plain message.
- [ ] Native date picker: Other date opens the iPhone wheel or calendar. Days after today can't be picked. Pick 5 April and 6 April and check the entry lands in the right tax year (Entries and Export).
- [ ] Haptics: with Settings > Vibration on tap on, buttons and keypad keys give a light tap; turn it off and they stop. Nothing vibrates when a button is greyed out.
- [ ] VoiceOver: greyed-out Save ("Type an amount") and "Type a name to start" are read as dimmed. Keypad keys read as numbers, "Decimal point" and "Delete last digit". Chips and the 25%/30% choices read as selected or not. Entry rows read as "money in" or "money out" with the amount. The "Entry deleted" bar's Undo can be reached before it goes.
- [ ] Dynamic Type: at the largest Accessibility text size, the Quarter cards, the keypad, the category list, Export cards and Settings fit with nothing cut off; long names ("Plumbing and heating", "Flat 2, 14 Mill Lane") wrap rather than overlap the amount.
- [ ] A full phone: with the iPhone storage nearly full, add an entry. It either saves or says "Couldn't save ... no room left"; it never says Saved and then loses the entry after the app is closed.
- [ ] Mortgage interest: on a rental, add a cost as "Mortgage interest (homes)". The Quarter screen leaves it out of money out and says why; the property quarter pack has it in box 44 with the explanation line.
- [ ] Year-end dates (change the iPhone date in Settings > General > Date & Time, then set it back): on 20 April, the Quarter screen shows Q4 due 7 May and Export opens on the year just ended, with the new year one tap away.
- [ ] Left open over midnight: open the Quarter screen at 23:58, lock the phone, unlock after midnight. "Today" on an entry from before now says "Yesterday", and on the night of 5 July (or any 5th that ends a quarter) the quarter line moves on by itself. Leave the app in the background overnight and open it in the morning: the dates are right without closing the app.
- [ ] Double tap: type an amount and tap Save twice fast as the sheet slides down. Exactly one new entry appears.
- [ ] iOS 26 glass: the tab bar and the Settings, Income sources and Privacy headers look right in light and dark (the web preview cannot show glass).
- [ ] Settings > Privacy policy opens and reads correctly with no internet.
