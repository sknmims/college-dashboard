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

## Files to OneDrive (optional)

Adds files from any device to a subject's folder in OneDrive. It needs the sync above. A file waits in your Supabase project, not locked, until a Power Automate flow has saved it, and is then deleted. The limit is 50 MB a file.

1. Run `tools/uploads.sql` in the SQL editor, and deploy `tools/uploads.ts` as a function named `up` with JWT checking off.
2. Set your row's `flow` to a second long name made from the same secret: `nameOf(secret, "flow")` in `lib/sync.js`.
3. Make a flow that runs every 5 minutes. It reads `/functions/v1/up?f=<that name>` with the RSS connector, saves each item's link to the path in its title with OneDrive's "Upload file from URL", then reads the same address with `&ok=<id>&size=<bytes>`, or `&no=<id>` if it failed.
4. To list what's in OneDrive on every device, even with the PC off, make a second flow. It reads `&have=1` for the keys sent so far, then sends only what changed, as `&gone=<key>` or `&add=<key>`. A key is `path|size` in URL-safe base64. Names and sizes are stored, not locked; the files stay in OneDrive.

To run it on your own computer: `python -m http.server 8123`, then open http://localhost:8123. Tests: `node tools/check.mjs`.

It includes [pdf.js](https://mozilla.github.io/pdf.js/), [SheetJS](https://sheetjs.com) and the Anybody and Manrope fonts. Their licences are in `vendor/` and `fonts/`.
