# College dashboard

Timetable, attendance, batch directory, course files and deadlines for one trimester, as a web app you can install on a phone or laptop.

**Open it:** https://sknmims.github.io/college-dashboard/

The app is empty until you add your own files. A classmate's batch pack sets it up in one go. Otherwise, add the batch list, timetable and elective list, and Claude can read the course outlines for you: see [SETUP-WITH-CLAUDE.md](SETUP-WITH-CLAUDE.md).

Everything you add stays in your browser on your device. Nothing is uploaded. Batch lists hold other people's details, so never commit one here.

To run it on your own computer: `python -m http.server 8123`, then open http://localhost:8123. Tests: `node tools/check.mjs`.

It includes [pdf.js](https://mozilla.github.io/pdf.js/), [SheetJS](https://sheetjs.com) and the Anybody and Manrope fonts. Their licences are in `vendor/` and `fonts/`.
