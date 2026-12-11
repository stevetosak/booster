import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { agentsBand } from "./agents";
import { AgentsBand } from "./AgentsBand";
import type { BoardAgents } from "./core";
import { session } from "./fixtures";

const agents: BoardAgents = {
  readAt: "", problems: [], errors: [],
  agents: [
    { name: "infra", store: "github.com/o/infra", repositories: [], systems: ["mail"], sessions: [{ id: "im", role: "main" }] },
    { name: "work", repositories: ["github.com/o/doma"], systems: [], sessions: [] },
  ],
  threads: [
    { id: "r-1", summary: "Open port 587", from: { agent: "work" }, to: "infra", status: "open", hops: 1, last: { verb: "request", by: "work", at: "2026-12-11T10:54:00Z" } },
    { id: "r-2", summary: "A DNS record", from: { agent: "work" }, to: "infra", status: "open", hops: 4, waits: "operator", last: { verb: "request", by: "work", at: "2026-12-11T10:00:00Z" } },
  ],
};

test("the heads with their marks, then each thread with its route; amber only for what waits for the Operator", () => {
  const band = agentsBand(agents, [session("im@infra:waiting")], "/home/me", new Date("2026-12-11T11:00:00Z"))!;
  const html = renderToStaticMarkup(<AgentsBand band={band} onShow={() => {}} />);
  const heads = [...html.matchAll(/<section class="([^"]+)" aria-label="The Agent (\w+)"/g)].map((m) => `${m[2]} ${m[1]}`);
  expect(heads).toEqual(["infra ag-head yours", "work ag-head yours"]);
  expect(html).toContain('<span class="state waiting" title="waits for you"></span><b>main</b>infra</button>');
  expect(html).toContain("no session");
  // The held thread comes first; with no main session for work, it has no session to go to.
  const rows = [...html.matchAll(/<button class="(ag-row thr[^"]*)" type="button"( disabled="")?/g)].map((m) => `${m[1]}${m[2] ? " disabled" : ""}`);
  expect(rows).toEqual(["ag-row thr yours disabled", "ag-row thr"]);
  expect(html).toContain('<span class="ag-pill yours">waits for you</span><span class="last">hop 4: kalfa request release r-2</span>');
  expect(html).toContain('<span class="ag-pill">open</span><span class="last">work asked · infra&#x27;s move</span><span class="when">6 min</span>');
});

test("a band with no live thread says so", () => {
  const band = agentsBand({ ...agents, threads: [] }, [], "/home/me")!;
  expect(renderToStaticMarkup(<AgentsBand band={band} onShow={() => {}} />)).toContain("No live request thread.");
});
