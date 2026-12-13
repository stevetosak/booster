import type { KeyboardEvent } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import type { Note } from "./core";
import { note, propsOf, sentAt, session } from "./fixtures";
import { openByProject } from "./notes";
import { changeNotes, firstNotes, notesList, type NotesChange, type NotesState } from "./notesList";
import { NoteReader, NoteRow, notesKey, NotesPlace } from "./NotesPlace";
import { NoteLines, NotesTool } from "./NotesTool";
import type { FrameOf } from "./Slots";

const now = new Date("2026-12-04T12:00:00Z");
const notes: Note[] = [
  note("1@p", { text: "Tabs get cut\n\nand wrap <b>badly</b>", context: "the Overview" }),
  note("2@q"),
  note("3@p"),
  note("4@p", { text: "An old idea", ...sentAt("2026-12-02T10:00:00Z") }),
  note("5@p", { text: "A slip", done: "2026-12-03T10:00:00Z" }),
];
const src = { notes, projects: ["q", "p"], current: "p" };
const noop = () => {};
const ways = { onSend: noop, onStart: noop, onEdit: noop, onDone: noop, onReopen: noop, onDelete: noop };
const state = (...changes: NotesChange[]) => changes.reduce((s, c) => changeNotes(s, c, src), firstNotes);
const draw = (s: NotesState, of = src) =>
  renderToStaticMarkup(<NotesPlace {...ways} list={notesList(of, s)} state={s} sessions={[session("a@p")]} now={now} root={{ current: null }} onChange={noop} />);
const says = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "|").split("|").map((t) => t.trim()).filter(Boolean);
const buttons = (html: string) => [...html.slice(html.indexOf('class="np-read"')).matchAll(/<button[^>]*>(?:<svg[^]*?<\/svg>)?([^<]*)/g)].map((m) => m[1]);
const about = (html: string) => /class="np-read".*?<p class="about">(.*?)<\/p>/.exec(html)![1].replace(/<!-- -->/g, "");

test("the place lists the notes with the current Project first, and shows its first one whole, as text", () => {
  const html = draw(firstNotes);
  const text = says(html);
  expect(text.slice(0, 6)).toEqual(["All", "3", "p", "2", "q", "1"]);
  expect(text.filter((t) => ["Tabs get cut", "idea 3", "idea 2"].includes(t))).toEqual(["Tabs get cut", "idea 3", "idea 2"]);
  expect(html).toContain('<div class="text">Tabs get cut\n\nand wrap &lt;b&gt;badly&lt;/b&gt;</div>');
  expect(about(html)).toMatch(/^Written 1 Dec \d\d:\d\d in p, while the window showed the Overview\.$/);
  expect(buttons(html)).toEqual(["Send to a session", "New session with it", "Edit", "Done"]);
  expect(html.match(/tabindex="0"/g)).toHaveLength(1); // Tab goes to the list once
});

test("the sent and done notes fold under their count, and have no way to a session", () => {
  expect(says(draw(firstNotes))).toContain("1 sent, 1 done");
  expect(draw(firstNotes)).not.toContain("An old idea");
  const sent = draw(state({ do: "unfold" }, { do: "show", note: "4" }));
  expect(sent).toContain("Fold the sent and done notes");
  expect(about(sent)).toMatch(/^Sent to “Claude Code” 2 Dec \d\d:\d\d\. Written/);
  expect(buttons(sent)).toEqual([]);
  expect(buttons(draw(state({ do: "unfold" }, { do: "show", note: "5" })))).toEqual(["Put it back", "Delete it for good"]);
});

test("a note marked done has its way back at once", () => {
  const html = draw(state({ do: "done", note: "5" }));
  expect(html.replace(/<!-- -->/g, "")).toContain("“A slip” is done.");
  expect(buttons(html)[0]).toBe("Undo");
  const back: string[] = [];
  const reader = NoteReader({ ...ways, list: notesList(src, state({ do: "done", note: "5" })), sessions: [], now, onChange: noop, onReopen: (id) => back.push(id) });
  (propsOf(reader, "btn sm")!.onClick as () => void)();
  expect(back).toEqual(["5"]);
});

test("several picked notes show together with what they can do", () => {
  const html = draw(state({ do: "pick", note: "2" }));
  expect(says(html)).toEqual(expect.arrayContaining(["2 notes picked"]));
  expect(html).toContain('<ul class="np-picked"><li>Tabs get cut</li><li>idea 2</li></ul>');
  expect(buttons(html)).toEqual(["New session with these notes", "Send them to a session", "Clear the choice"]);
  expect(html.match(/np-item picked/g)).toHaveLength(2);
});

describe("the choice by mouse and by keys", () => {
  const changes: NotesChange[] = [];
  const onChange = (c: NotesChange) => changes.push(c);
  const taken = () => changes.splice(0);

  test("a click shows a note, and Ctrl+click picks it", () => {
    const row = NoteRow({ note: notes[1], about: "", shown: false, picked: false, first: false, onChange });
    const click = propsOf(row, "np-item")!.onClick as (ev: object) => void;
    click({ ctrlKey: false, metaKey: false });
    click({ ctrlKey: true, metaKey: false });
    expect(taken()).toEqual([{ do: "show", note: "2" }, { do: "pick", note: "2" }]);
  });

  test("Ctrl+Down and Space pick a second note, Down shows it, and Esc ends the choice", () => {
    let at = "1";
    const rows = ["1", "3", "2"].map((id) => ({ dataset: { note: id }, focus: () => void (at = id) }));
    const root = { querySelectorAll: () => rows, querySelector: () => rows[0], focus: noop } as unknown as HTMLElement;
    let s = firstNotes;
    const press = (key: string, ctrlKey = false, on: object = { dataset: { note: at } }) => {
      let stopped = false;
      const ev = { key, ctrlKey, shiftKey: false, altKey: false, metaKey: false, target: on, preventDefault: () => void (stopped = true), stopPropagation: noop };
      notesKey(ev as unknown as KeyboardEvent<HTMLElement>, notesList(src, s), root, (c) => {
        s = changeNotes(s, c, src);
      });
      return stopped;
    };
    expect(press("ArrowDown", true)).toBe(true);
    expect([at, s]).toEqual(["3", firstNotes]); // only the keys went there
    press(" ");
    press("ArrowDown", true);
    press(" ");
    expect(notesList(src, s).picked.map((n) => n.id)).toEqual(["1", "3", "2"]);
    press("Escape");
    expect([at, s.picked]).toEqual(["1", []]);
    expect(press("Escape")).toBe(false); // the place has no other use for it
    press("ArrowDown");
    expect([at, notesList(src, s).shown?.id]).toEqual(["3", "3"]);
    press("ArrowDown", false, root);
    expect([at, notesList(src, s).shown?.id]).toEqual(["2", "2"]);
  });
});

describe("the Notes view", () => {
  const frame = { slot: "rightTop", onFold: noop, onMenu: noop } as FrameOf;
  test("has the open notes, one line each, the current Project first", () => {
    const text = says(renderToStaticMarkup(<NotesTool frame={frame} groups={openByProject(src)} onOpen={noop} onNew={noop} />));
    expect(text.filter((t) => !/^\d+ Dec/.test(t)).slice(-5)).toEqual(["p", "Tabs get cut", "idea 3", "q", "idea 2"]);
    expect(renderToStaticMarkup(<NotesTool frame={frame} groups={[]} onOpen={noop} onNew={noop} />)).toContain("No open notes.");
  });

  test("a click opens the note", () => {
    const opened: string[] = [];
    const lines = NoteLines({ groups: openByProject({ ...src, current: "q" }), today: now, onOpen: (id) => opened.push(id) });
    (propsOf(lines, "nline")!.onClick as () => void)();
    expect(opened).toEqual(["2"]);
  });
});
