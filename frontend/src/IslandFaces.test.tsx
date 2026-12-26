import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { Session } from "./core";
import { finished, session } from "./fixtures";
import { AskFace, DoneFace, islandQuestion } from "./IslandFaces";
import { OpenIsland, type Open } from "./OpenIsland";
import { ProjectMarks } from "./ProjectMark";

const noop = () => {};
const tool = (name: string, detail: string): Session => ({ ...session("a@p"), status: { state: "waiting", since: "", detail: name }, tool: { name, detail, since: "" } });

test("a question stands in the agent's words, and a wish for a tool with what it is about", () => {
  expect(islandQuestion(session("a@p:asks"), "/home")).toEqual({ text: "Merge it?", own: true });
  expect(islandQuestion(tool("AskUserQuestion", "Which reminders do I build?"), "/home")).toEqual({ text: "Which reminders do I build?", own: true });
  expect(islandQuestion(tool("Bash", "npm install"), "/home")).toEqual({ text: "May it run this?", code: "npm install" });
  expect(islandQuestion(tool("Edit", "/p/p/src/days.ts"), "/home")).toEqual({ text: "May it use Edit?", code: "src/days.ts" });
});

test("a session that waits with no question says why", () => {
  const waits = (detail?: string): Session => ({ ...session("a@p"), status: { state: "waiting", since: "", detail } });
  expect(islandQuestion(waits("start"), "/home").text).toBe("It waits for you at its start.");
  expect(islandQuestion(waits("harbour"), "/home").text).toBe("It waits for you: harbour.");
  expect(islandQuestion(waits("AskUserQuestion"), "/home").text).toBe("It asks you a question.");
  expect(islandQuestion({ ...waits("ended"), stopped: { at: "2026-12-13T14:05:00" } }, "/home").text).toBe("Claude Code ended here at 14:05.");
});

test("the question says who asks, and how many more do", () => {
  const face = (more: number) => renderToStaticMarkup(<AskFace session={{ ...session("a@p:asks"), name: "Tide tables" }} of="harbour" home="/home" more={more} onGo={noop} onLater={noop} />);
  expect(face(0)).toMatch(/Tide tables<\/span><span class="of">harbour/);
  expect(face(0)).not.toContain("more");
  expect(face(1)).toContain("1 more asks");
  expect(face(2)).toContain("2 more ask<");
});

test("a call shows the mark of the caller's Project, and a sign for an agent in Folders", () => {
  const call = (text: string) =>
    renderToStaticMarkup(
      <ProjectMarks.Provider value={new Map([["p", { letters: "pa", colour: 0 }]])}>
        <AskFace session={session(text)} home="/home" more={0} onGo={noop} onLater={noop} />
      </ProjectMarks.Provider>,
    );
  expect(call("a@p:asks")).toMatch(/class="caller"><span class="pmark"[^>]*>pa</);
  expect(call("a:asks")).toContain('class="caller"><svg');
});

test("a word says whose work is done and what came of it", () => {
  expect(renderToStaticMarkup(<DoneFace session={{ ...finished("a@p"), name: "Tide tables" }} />)).toMatch(/Tide tables<\/span> is done<\/strong><span class="came">result of a</);
});

test("only what the Operator opened dims the window, and each action has its light", () => {
  const ref = { current: null };
  const island = (open: Omit<Open, "key" | "face">) => renderToStaticMarkup(<OpenIsland pill={ref} lights={ref} open={{ key: "x", face: <b>face</b>, ...open }} />);
  const note = island({ action: "note", modal: { onDismiss: noop } });
  expect(note).toContain('class="scrim on"');
  expect(note).toContain('class="open-island on" data-action="note"><');
  expect(note).toContain('class="face" data-action="note"'); // its picture keeps the light while another one opens
  const question = island({ action: "question" });
  expect(question).toContain('class="scrim"');
  expect(question).toContain('class="open-island on" data-action="question" role="status"');
  expect(renderToStaticMarkup(<OpenIsland pill={ref} lights={ref} open={null} />)).toContain('class="open-island"');
});
