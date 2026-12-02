import { describe, expect, it, test } from "vitest";
import { fileFields, matchItems, parts } from "./match";

const paths = [
  "internal/notes/notes.go",
  "frontend/src/notes.ts",
  "frontend/src/NotesPane.tsx",
  "frontend/src/editor/Editors.ts",
  "frontend/src/codeRoom.ts",
  "docs/design.md",
  "README.md",
];
const files = (query: string) => matchItems(paths, query, fileFields).map((m) => m.item);

describe("matchItems", () => {
  it("keeps every item in its order with no query", () => {
    expect(files("  ")).toEqual(paths);
  });

  it("finds a file by the start of its name first", () => {
    expect(files("notes")[0]).toMatch(/notes\.(go|ts)$/);
    expect(files("notes")).toContain("frontend/src/NotesPane.tsx");
    expect(files("notes")).not.toContain("README.md");
  });

  it("finds a file by its camel case words", () => {
    expect(files("NP")[0]).toBe("frontend/src/NotesPane.tsx");
    expect(files("coro")[0]).toBe("frontend/src/codeRoom.ts");
  });

  it("matches a folder with a slash in the query", () => {
    expect(files("internal/notes")).toEqual(["internal/notes/notes.go"]);
  });

  it("matches each word of a query of several words", () => {
    expect(files("notes go")).toEqual(["internal/notes/notes.go"]);
  });

  it("drops what does not hold the letters", () => {
    expect(files("zzz")).toEqual([]);
  });

  it("marks the typed letters in the name and the folder", () => {
    const [m] = matchItems(["internal/notes/notes.go"], "notes", fileFields);
    expect(m.label).toEqual([{ start: 0, end: 5 }]);
    expect(parts("notes.go", m.label)).toEqual([
      { text: "notes", marked: true },
      { text: ".go", marked: false },
    ]);
  });

  it("stops at the limit", () => {
    expect(matchItems(paths, "s", fileFields, 2)).toHaveLength(2);
    expect(matchItems(paths, "", fileFields, 2)).toHaveLength(2);
  });

  it("matches a name with no path", () => {
    const projects = ["booster", "kalfa", "cloud-infra", "tosak-net"];
    expect(matchItems(projects, "ci", (p) => ({ label: p })).map((m) => m.item)[0]).toBe("cloud-infra");
    expect(matchItems(projects, "bst", (p) => ({ label: p })).map((m) => m.item)).toEqual(["booster"]);
  });
});

test("words mode takes each word of the query in one piece", () => {
  const actions = ["Files tool window", "Find in files", "Switch Project"];
  const label = (a: string) => ({ label: a });
  expect(matchItems(actions, "find in files", label, Infinity, "words").map((m) => m.item)).toEqual(["Find in files"]);
  expect(matchItems(actions, "proj", label, Infinity, "words").map((m) => m.item)).toEqual(["Switch Project"]);
  expect(matchItems(actions, "fiw", label, Infinity, "words")).toEqual([]);
  expect(matchItems(actions, "fiw", label).map((m) => m.item)).toEqual(["Files tool window"]);
});

describe("parts", () => {
  it("cuts a text at its marks", () => {
    expect(parts("abcdef", [{ start: 3, end: 4 }, { start: 0, end: 2 }])).toEqual([
      { text: "ab", marked: true },
      { text: "c", marked: false },
      { text: "d", marked: true },
      { text: "ef", marked: false },
    ]);
    expect(parts("abc", [])).toEqual([{ text: "abc", marked: false }]);
  });
});

test("a limit gives the first rows of the whole order, ties included", () => {
  const paths = Array.from({ length: 300 }, (_, i) => `dir${i % 7}/notes${i % 13}/file${i}.ts`);
  for (const q of ["n", "notes", "f1", "d3/n"]) {
    expect(matchItems(paths, q, fileFields, 8)).toEqual(matchItems(paths, q, fileFields).slice(0, 8));
  }
});
