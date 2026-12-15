# College dashboard

Timetable, attendance, batch directory, course files and deadlines for one trimester, as a web app you can install on a phone or laptop.

**Open it:** https://sknmims.github.io/college-dashboard/

The app is empty until you add your own files. A classmate's batch pack sets it up in one go. Otherwise, add the batch list, timetable and elective list, and Claude can read the course outlines for you: see [SETUP-WITH-CLAUDE.md](SETUP-WITH-CLAUDE.md).

Everything you add stays in your browser on your device. Nothing is uploaded unless you set up the sync below. Batch lists hold other people's details, so never commit one here.

## Phone and PC sync (optional)

Keeps the timetable, courses, attendance, marks, tasks, mail items and the list of files in your folder the same on your devices. From the batch list, only your own entry is sent. Each device locks the data before sending it, so the store only holds text nobody else can read.

1. Make a free project at [supabase.com](https://supabase.com) and run `tools/sync.sql` in its SQL editor. Free projects pause after about a week without use, and you can restart them there.
2. Run `node tools/new-sync.mjs <project url> <publishable key> "College sync.json"`, then run the line it prints in the SQL editor.
3. On each device, open Settings, then "Phone and PC", and choose that file. A PC with its folder connected finds it by itself in the `College dashboard` folder.

The file opens your data, so never share it or commit it.

To run it on your own computer: `python -m http.server 8123`, then open http://localhost:8123. Tests: `node tools/check.mjs`.

It includes [pdf.js](https://mozilla.github.io/pdf.js/), [SheetJS](https://sheetjs.com) and the Anybody and Manrope fonts. Their licences are in `vendor/` and `fonts/`.
