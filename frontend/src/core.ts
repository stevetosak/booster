/** The core's HTTP API over loopback TCP, as the window's page reaches it. */

export type Kind = "claude" | "pi" | "shell";

export interface Size {
  cols: number;
  rows: number;
}

/** What an agent does; a shell has none. */
export interface AgentStatus {
  state: "starting" | "working" | "waiting" | "idle";
  since: string;
  /** What a waiting agent asks about. */
  detail?: string;
  /** How many background tasks an idle agent left running. */
  background?: number;
}

export interface SessionInfo {
  id: string;
  kind: Kind;
  dir: string;
  /** What the Operator named it. */
  name?: string;
  /** What the program calls itself. */
  title: string;
  size: Size;
  started: string;
  status?: AgentStatus;
}

/** A session of the feed, with the worktree it is in. */
export interface Session extends SessionInfo {
  /** None for a folder in no Project. */
  project?: string;
  worktree?: string;
  branch?: string;
}

export interface Worktree {
  dir: string;
  branch?: string;
  bare?: boolean;
  /** Its folder is gone. */
  prunable?: boolean;
}

export interface Project {
  name: string;
  /** The main checkout. */
  dir: string;
  worktrees: Worktree[] | null;
  error?: string;
}

/** The agent session that got a note. */
export interface NoteSent {
  session: string;
  /** The session's title then. */
  title: string;
  at: string;
}

/** An idea the Operator wrote down, for an agent to do. */
export interface Note {
  id: string;
  project: string;
  text: string;
  /** What the window showed when it was written. */
  context?: string;
  created: string;
  sent?: NoteSent;
}

/** What is open now. */
export interface Feed {
  projects: Project[];
  sessions: Session[];
  /** None from a core older than the notes. */
  notes?: Note[];
  error?: string;
}

export interface Step {
  label: string;
}

export interface BoardTask {
  id: string;
  goal: string;
  status: "open" | "closed";
  branch?: string;
  /** The path of its Plan from the repository's root, as the Plan's path. */
  plan?: string;
  closed?: string;
  /** When its record was last written. */
  updated: string;
  next?: string;
  /** The titles of its closed Sections, the first first. */
  sectionTitles?: string[];
  /** The checkout that has the Task's branch. */
  worktree?: string;
  /** The live sessions in that checkout. */
  sessions?: string[];
}

export interface BoardPlan {
  path: string;
  title: string;
  /** "active", "proposed", …: an open Plan. */
  status: string;
  progress: { done: number; total: number };
  next?: Step;
}

export interface BoardDeferred {
  id: string;
  summary: string;
  created: string;
  condition?: string;
}

interface Reading {
  readAt: string;
  problems: string[];
  errors: string[];
}

export interface BoardProject extends Reading {
  name: string;
  dir: string;
  tasks: BoardTask[];
  plans: BoardPlan[];
  deferred: BoardDeferred[];
}

export interface Board {
  projects: BoardProject[];
  personal: Reading & { deferred: BoardDeferred[] };
}

/** One entry of a folder of a checkout. */
export interface Entry {
  name: string;
  dir?: boolean;
  /** git ignores it. */
  ignored?: boolean;
}

/** A file's text and its version on disk. */
export interface FileText {
  text: string;
  version: string;
}

/** What changed in the folders a window watches: these paths, or anything (all). */
export interface FileChanges {
  dir: string;
  paths?: string[];
  all?: boolean;
}

/** How a file changed since the base of a checkout's changes. */
export type ChangeStatus = "modified" | "added" | "removed" | "untracked";

/** A changed file, with the lines it adds and removes; a binary file has no lines. */
export interface ChangedFile {
  /** Its path in the checkout, slash-separated. */
  path: string;
  status: ChangeStatus;
  added: number;
  removed: number;
  binary?: boolean;
}

/**
 * A checkout's changes: in a worktree, since its branch left the main
 * branch; in the main checkout, what is not committed.
 */
export interface Changes {
  dir: string;
  /** The commit the changes start from (the empty tree before the first commit); none when they cannot be read. */
  base?: string;
  /** What they are since: the main checkout's branch, or its commit; none in the main checkout. */
  since?: string;
  /** By path. */
  files: ChangedFile[];
  /** Why they cannot be read. */
  error?: string;
}

/** A call the core answered with an error, with its HTTP status. */
export class CoreError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Where the core listens and the token it takes; a new core has new ones. */
export interface Address {
  base: string;
  token: string;
}

/** What the page URL that the window opened says. */
export interface PageParams {
  address: Address;
  /** The folder offered for a session in no Project. */
  home: string;
  /** The session to show first; "" for none. */
  session: string;
}

export function readParams(): PageParams {
  const q = new URLSearchParams(location.search);
  const base = q.get("core");
  const token = q.get("token");
  if (!base || !token) {
    throw new Error("the page URL has no core or token parameter; open it from the booster binary");
  }
  return { address: { base, token }, home: q.get("home") ?? "", session: q.get("session") ?? "" };
}

/**
 * The core's API. Every call and socket takes the address of the moment, so
 * after locate each one that tries again reaches the new core.
 */
export class Core {
  constructor(
    private address: Address,
    private readonly locator: () => Promise<Address>,
  ) {}

  /**
   * Asks the window where the core listens now, after a lost connection. The
   * window starts a core when none answers, and that core starts the sessions
   * again with the same ids.
   */
  async locate(): Promise<void> {
    this.address = await this.locator();
  }

  create(kind: Kind, dir: string, size: Size): Promise<SessionInfo> {
    return this.call("POST", "/api/sessions", { kind, dir, size });
  }

  rename(id: string, name: string): Promise<void> {
    return this.call("POST", `/api/sessions/${id}/name`, { name });
  }

  close(id: string): Promise<void> {
    return this.call("DELETE", `/api/sessions/${id}`);
  }

  addNote(project: string, text: string, context: string): Promise<Note> {
    return this.call("POST", "/api/notes", { project, text, context });
  }

  editNote(id: string, project: string, text: string): Promise<Note> {
    return this.call("PUT", `/api/notes/${id}`, { project, text });
  }

  removeNote(id: string): Promise<void> {
    return this.call("DELETE", `/api/notes/${id}`);
  }

  /** Types the note into an agent session; the core marks it sent once it arrived. */
  sendNote(id: string, session: string): Promise<Note> {
    return this.call("POST", `/api/notes/${id}/send`, { session });
  }

  /** Starts an agent session with the note as its first prompt. */
  startNote(id: string, kind: Kind, dir: string, size: Size): Promise<{ note: Note; session: SessionInfo }> {
    return this.call("POST", `/api/notes/${id}/start`, { kind, dir, size });
  }

  /** Puts a Project at a place in the rail, 0 the first. */
  moveProject(name: string, to: number): Promise<void> {
    return this.call("POST", `/api/projects/${encodeURIComponent(name)}/move`, { to });
  }

  /** A folder's entries, "" for the top of the checkout. */
  listFiles(project: string, dir: string, folder: string): Promise<Entry[]> {
    return this.call("GET", this.filePath("files", project, dir, folder));
  }

  readFile(project: string, dir: string, path: string): Promise<FileText> {
    return this.call("GET", this.filePath("file", project, dir, path));
  }

  /** Saves over the version base; a CoreError with status 409 when the file on disk is not that version any more. */
  saveFile(project: string, dir: string, path: string, text: string, base: string): Promise<FileText> {
    return this.call("PUT", this.filePath("file", project, dir, path), { text, base });
  }

  /** A file's text at a base of the checkout's changes: "" for a file that is not in it. */
  baseText(project: string, dir: string, path: string, base: string): Promise<{ text: string }> {
    return this.call("GET", `${this.filePath("base", project, dir, path)}&${new URLSearchParams({ base })}`);
  }

  private filePath(route: string, project: string, dir: string, path: string): string {
    return `/api/projects/${encodeURIComponent(project)}/${route}?${new URLSearchParams({ dir, path })}`;
  }

  board(refresh: boolean): Promise<Board> {
    return this.call("GET", `/api/board${refresh ? "?refresh=1" : ""}`);
  }

  attachURL(id: string): string {
    return this.socketURL(`/api/sessions/${id}/attach`);
  }

  eventsURL(): string {
    return this.socketURL("/api/events");
  }

  /** A page cannot set headers on a WebSocket, so the token is in the query. */
  private socketURL(path: string): string {
    const url = new URL(path, this.address.base);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("token", this.address.token);
    return url.toString();
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const { base, token } = this.address;
    const res = await fetch(new URL(path, base), {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      throw new CoreError((await res.text()).trim() || `${method} ${path}: ${res.status}`, res.status);
    }
    return (await res.json()) as T;
  }
}
