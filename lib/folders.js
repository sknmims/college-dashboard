// Which folder inside a course a file goes to (FRAMEWORK.md, part 2). College and the flow builders both use this list, so they can't drift.
// Checked in order; the first rule with a word in the file's name wins. "" means the course's own top folder.
export const FOLDERS = ["Lectures", "Readings", "Project", "Assignments", "Textbook", "Notes"];
export const RULES = [
  ["", ["co", "course outline", "outline"]],
  ["Project", ["project", "rubric", "rubrics", "guideline", "guidelines", "group", "activity", "activities"]],
  ["Assignments", ["assignment", "assignments", "quiz", "submission"]],
  ["Lectures", ["lec", "lecture", "lectures", "slides", "deck", "ppt", "pptx"]],
  ["Textbook", ["textbook"]],
];
// The name as words: lower case, anything that isn’t a letter (digits too) becomes a space, a space at each end. The flows build the same text.
export const words = name => ` ${String(name).toLowerCase().replace(/[^a-z]+/g, " ").trim()} `;
// The course's book counts as Textbook when its title is in the name.
export const kindOf = (name, book = "") => { const w = words(name); if (book && w.includes(words(book).trim())) return "Textbook"; return RULES.find(([, ws]) => ws.some(x => w.includes(` ${x} `)))?.[0] ?? "Readings"; };
// The short label a file shows in lists: its folder's, or the first four letters of a folder made by hand. A file at the top of its course shows none, unless it's the book.
export const LABELS = { Lectures: "LEC", Readings: "READ", Project: "PROJ", Assignments: "ASGN", Textbook: "BOOK", Notes: "NOTE", General: "GEN" };
export const labelOf = (path, book) => { const s = String(path).split("/"), sub = s.length > 2 ? s[1] : /^general$/i.test(s[0]) ? "General" : book ? "Textbook" : ""; const k = Object.keys(LABELS).find(x => x.toLowerCase() === sub.toLowerCase()); return k ? LABELS[k] : sub.replace(/[^A-Za-z0-9]/g, "").slice(0, 4).toUpperCase(); };
