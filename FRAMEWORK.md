# Framework

The rules College, Mail, the flows and the store all follow. A change that breaks a rule changes the rule here first, in the same commit, and adds a line to the log at the end. The plan for what gets built next lives with the owner, outside this repository; this file is how it gets built.

## 1. Principles

1. **One daily place.** College is the hub for study, Mail is the mail app, and each hands the other what it needs instead of keeping a second copy.
2. **Phone first.** Every screen is designed for a phone, then widened. Something only a PC can do (the folder sync, a connected folder) shows the phone a clear state, never a gap.
3. **Sure, or ask.** Background work (flows, sorting, filing) acts by itself only when it's sure. Anything it isn't sure of goes to **Needs you** (part 3), never to a guess.
4. **No Claude in the background.** Nothing automatic uses Claude. Claude runs when you press a button, and says so on the button.
5. **One source for each list.** Folder names, course names, reading names, filing words: each is kept in one place and imported by the apps and the flow builders, so they can't drift.
6. **Same task, same screen.** Two places that do the same job use the same panel, with only the title, buttons and one or two fields changed (part 4).
7. **Nothing lost.** Anything that removes or moves asks once, can be undone, and keeps a copy (recycle bin, backup, Hidden).
8. **Anyone could set it up.** Nothing about one person is built in: their data comes from their own files and store. Setup works from the README alone.
9. **Private by default.** Repositories are public: no names, IDs, addresses, keys, course short names or links to private pages in them. Real data stays in the device, the store (locked) or a git-ignored folder.
10. **The plan is the default; exceptions are a quiet edit.** The apps assume what the outline and timetable say. When real life differs (a class runs over, a session is skipped), you correct it with a small control that's there when you look for it, not a prompt that asks every time. A correction only changes your own view: anything official (deadlines, tests) keeps to the outline.

## 2. Folders

One layout, the same in OneDrive and on the PC, whoever puts the file there: College, a flow, or you.

```
Trimester N/
  <Course>/
    <course outline>          the outline sits at the top of its course
    Lectures/                 slides and notes from class
    Readings/                 pre-reads, cases, articles, chapters handed out per session
    Project/                  group project guidelines, rubrics, drafts, submissions
    Assignments/              individual assignments, quizzes and their submissions
    Textbook/                 the course book
    Notes/                    your own notes, and anything Claude makes for the course
  General/                    timetables, batch lists, notices that belong to no course
  <Activity>/                 work that isn't a course (an internship, a club): the same folders where they fit
  To sort/                    only while nothing can tell where a file goes; shown in Needs you
  College dashboard/          the apps' own files
```

- **Six folder names, no others,** inside a course. A new kind of file goes in the nearest of the six, or the six change here first.
- **Depth:** course, then one of the six, then the file. No session folders: College knows each file's session from its name and your choices.
- **How a folder is chosen**, the same in College and the flows (`lib/folders.js`):
  1. The course outline goes to the course's top.
  2. Words in the name: lecture, lec, slides, deck, ppt → Lectures; project, rubric, guideline, group, activity → Project; assignment, quiz, submission → Assignments; textbook or the outline's book → Textbook.
  3. A file set for a reading, or a case, pre-read, article or chapter → Readings.
  4. Anything else → Readings, and College lists it under the session it can find, or in Needs you.
- **Moves keep your choices:** a choice is remembered by course and file name.
- **Move, Delete and Replace** go one way: College asks the store, the flow changes OneDrive, and a note tells the PC's folder sync to do the same. The sync never takes a missing file as a delete or a move.
- **Duplicates:** before a file is saved, the same name and size anywhere in that course counts as already there.

## 3. Needs you

One place in each app, the same look in both, for everything the apps weren't sure about: a file in To sort, a mail with no course, a file matched to no reading, a link with no subject. Each item shows what's unsure, the apps' best guess, and one row of buttons: the guess, Choose…, Hide. Choose… opens the same picker as everywhere else (part 4). An empty Needs you is the normal state; a count shows on the app's tab only when it isn't empty.

## 4. Screens

- **One picker** for "what is this for": subject, then session, then reading (or a new one), then folder for files. The same piece of screen in Add files, the file panel, Add a link, the link panel and Needs you. A link has no folder.
- **Every add is offered everywhere it makes sense:** a file or link can be added from the Files page and from a reading in a course; both open the same panel, filled in from where you were.
- **Where it goes:** a panel that saves or moves a file says where, always in the words "In <Course>, then <Folder>."
- **One word per action, the same on every screen:**

  | Word | Means | Toast |
  |---|---|---|
  | Open | open the file, link or mail | none |
  | Replace | send a new version in its place | Sent |
  | Move | put it in another folder | Moved |
  | Delete | gone; OneDrive's recycle bin keeps it 93 days | Deleted |
  | Hide | out of sight; back from Hidden | Hidden |
  | Undo my choice | the apps work it out again | Back to automatic |
  | Save / Cancel | keep or drop what's in the panel | Saved |

- **Removing** asks once and says what goes and how to get it back; the toast has Undo when it can.
- **Icons:** with words in a row of actions; alone only where the same icons repeat (Mail's selection bar), always with a label for screen readers.
- **Claude buttons** say "Ask Claude" or "Draft a reply", and show what they'll read before they run.
- **Empty and error states** say what to do next, in one sentence and one button.

## 5. Checks

- Each rule above that code can break has a case in a check that runs before publishing: `tools/check.mjs` (College), `check.mjs` (Mail), the flow check, `tools/sync.check.ps1`.
- Before any publish: the checks pass, the change is tried on the safe test copy, and the owner says yes.

## Log

- 22 Dec 2026: first version, folders and screens.
- 22 Dec 2026: rewritten for the whole product after the strategy session: principles, Needs you, the word table, checks.
- 23 Dec 2026: principle 10, the plan is the default (from "what a class covered").
