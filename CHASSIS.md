# Replay: chassis checklist

Made by factory/newapp.py from Quarterbook's generic parts. Rewrite each flagged file's app-specific words before the first build; delete what the app does not use (lock, backup).

- [ ] app.json: receipt
- [ ] PHONE-CHECKLIST.md: Entries, HMRC, Income source, entries, income source, quarter pack
- [ ] e2e/run.sh: Quarter pack, entries, income source, quarter pack
- [ ] src/app/_layout.tsx: Income source, Mileage, businesses, mileage, receipt
- [ ] src/app/privacy.tsx: Receipt, entries, income source, mileage, quarter pack, receipt
- [ ] src/app/settings.tsx: HMRC, Income source, Mileage, businesses, entries, income source
- [ ] src/app/welcome.tsx: HMRC, Making Tax Digital, Self-employ, businesses, income source
- [ ] src/components/lock-gate.tsx: receipt
- [ ] src/components/save-backup.ts: receipt
- [ ] src/lib/pro-common.ts: HMRC, Receipt, entries, income source, mileage, quarter pack
- [ ] src/lib/rate.ts: quarter pack
- [ ] src/lib/files.ts: Entries, HMRC, Receipt, entries, receipt

Also per app: icon, splash colours, app.json plugins and permission texts, Pro features in src/lib/pro-common.ts, domain screens under src/app, data model and its tests, store listing (store/listing.json) and a factory/apps.json entry.
