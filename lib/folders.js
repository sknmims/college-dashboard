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
