import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { project, session } from "./fixtures";
import { NoteDialog } from "./dialogs";
import { ProjectMark, ProjectMarks } from "./ProjectMark";
import { opens, ProjectList, ProjectPicker } from "./ProjectPicker";
import { SwitchProject } from "./SwitchProject";
import { groupsOf } from "./model";

const marks = new Map([
  ["harbor", { letters: "ha", colour: 0 }],
  ["ledger", { letters: "le", colour: 7 }],
]);
const html = (node: ReactNode) => renderToStaticMarkup(<ProjectMarks.Provider value={marks}>{node}</ProjectMarks.Provider>);
const noop = () => {};

describe("a Project's mark", () => {
  test("says its Project on hover and to a screen reader", () => {
    const h = html(<ProjectMark project="harbor" />);
    expect(h).toContain(">ha</span>");
    expect(h).toContain('title="harbor" role="img" aria-label="harbor"');
    expect(h).toContain("background-color:oklch(0.5 0.125 255)");
  });
  test("beside the name a screen reader does not say it again", () => {
    const h = html(<ProjectMark project="ledger" named />);
    expect(h).toContain('title="ledger" aria-hidden="true"');
    expect(h).not.toContain("aria-label");
  });
  test("what is no Project has none", () => {
    expect(html(<ProjectMark project={undefined} />)).toBe("");
    expect(html(<ProjectMark project="gone" />)).toBe("");
    expect(html(<ProjectMark project={undefined} plain="quay" />)).toBe('<span class="pmark plain" aria-hidden="true">qu</span>');
  });
});

test("Switch Project shows each Project's mark, and none for Folders", () => {
  const h = html(<SwitchProject groups={groupsOf({ projects: [project("harbor"), project("ledger")], sessions: [session("a")] })} offers={[]} onSelect={noop} onOffer={noop} onAdd={noop} onDismiss={noop} />);
  expect(h.match(/class="pmark"[^>]*title="\w+"/g)).toHaveLength(2);
  expect(h).toContain("Folders");
});

describe("the Project picker", () => {
  const list = (typed: string, project = "ledger") => html(<ProjectList at={{ x: 0, y: 0 }} typed={typed} label="The Project" project={project} projects={["harbor", "ledger", "atlas"]} onChoose={noop} onDismiss={noop} />);
  const rows = (h: string) => [...h.matchAll(/<button.*?<\/button>/g)].map(([b]) => ({ name: b.replace(/<span class="pmark".*?<\/span>/, "").replace(/<[^>]+>/g, ""), selected: b.includes('aria-current="true"'), chosen: b.includes("Chosen now") }));

  test("a button with the mark and the name, which opens the list", () => {
    const h = html(<ProjectPicker project="harbor" projects={["harbor", "ledger"]} title="The Project the note is for" onChoose={noop} />);
    expect(h).toMatch(/^<button class="project-btn" type="button" aria-haspopup="dialog" aria-expanded="false" title="The Project the note is for"><span class="pmark".*>ha<\/span><span class="name">harbor<\/span>/);
  });
  test("the New note box has it in place of the browser's list", () => {
    const h = html(<NoteDialog initial={{ project: "ledger", title: "", text: "" }} projects={["harbor", "ledger"]} onChange={noop} onSave={noop} onDismiss={noop} />);
    expect(h).not.toContain("<select");
    expect(h).toContain('<span class="name">ledger</span>');
  });
  test("with no Project to choose it is off", () => {
    const h = html(<ProjectPicker project="" projects={[]} title="" onChoose={noop} />);
    expect(h).toContain("disabled");
    expect(h).toContain("No Project");
  });
  test("the list has every Project in the Operator's order, the chosen one selected", () => {
    expect(rows(list(""))).toEqual([
      { name: "harbor", selected: false, chosen: false },
      { name: "ledger", selected: true, chosen: true },
      { name: "atlas", selected: false, chosen: false },
    ]);
  });
  test("what was typed narrows it, the best one selected", () => {
    expect(rows(list("at"))).toEqual([{ name: "atlas", selected: true, chosen: false }]);
    expect(list("zz")).toContain("No Project has this name.");
  });
  test("Enter, Space, the arrows and a letter open it; keys of the window and of the box do not", () => {
    const key = (key: string, more = {}) => opens({ key, ctrlKey: false, altKey: false, metaKey: false, ...more });
    expect(["Enter", " ", "ArrowDown", "ArrowUp"].map((k) => key(k))).toEqual(["", "", "", ""]);
    expect(key("h")).toBe("h");
    expect([key("Tab"), key("Escape"), key("Shift"), key("Enter", { ctrlKey: true }), key("n", { ctrlKey: true })]).toEqual([null, null, null, null, null]);
  });
});
