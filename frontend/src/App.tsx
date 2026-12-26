import { CircleExclamationPoint, NotebookPen, Plus, Search, Settings as SettingsIcon } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { actionsAt } from "./actions";
import { ActivityTool } from "./ActivityTool";
import { AgentsTool, hasRow } from "./AgentsTool";
import { agentsOf, AskWatch, draftOf, noteOf, turnKey } from "./ask";
import { AskDrawer } from "./AskDrawer";
import { plural } from "./overview";
import { OverviewPage } from "./OverviewPage";
import { OffersDialog } from "./OffersDialog";
import { OpenIsland, type IslandAction, type Open } from "./OpenIsland";
import { agentsIn, changesAt, firstToReview, totals } from "./changes";
import { ChangesTool } from "./ChangesTool";
import { useNow } from "./clock";
import { checkoutOf, emptyCheckout, isOutside, watchedFolders, type OpenFile } from "./code";
import { CodeFoot } from "./CodeFoot";
import { CodeRoom, monacoEditors, type Spot } from "./codeRoom";
import { CodeView } from "./CodeView";
import { configPlace, settingsFile } from "./configFiles";
import { CheckoutButton, CheckoutPicker, pickerClass } from "./CheckoutPicker";
import { archiveGroup, forYou, groupOf, isOpen as isOpenGroup, openCounts, rowKey } from "./board";
import { BoardLayer } from "./BoardLayer";
import { PickBar } from "./PickBar";
import { BoardPage } from "./BoardPage";
import { agentsFor, beforeWork, nameOf, theCards } from "./cards";
import { CardsTool } from "./CardsTool";
import { closeQuestion } from "./closing";
import { agentToOpen, checkoutsOf, crewOf, membersOf, seatOf, startPlaces } from "./crew";
import { Core, CoreError, readParams, type AgentChange, type AgentKind, type AskQuote, type FinishedSession, type Offer, type Overview, type Project, type Session, type ThemesState, type WaitingResult, type WorkClick } from "./core";
import { CloseDialog, CloseFileDialog, NoteDialog } from "./dialogs";
import { Dock } from "./Dock";
import { hasOpenTask, isEnded } from "./ended";
import { clickKey, workKey, worksThere } from "./elsewhere";
import { EndedStrip } from "./EndedStrip";
import { Events } from "./events";
import type { Row, SettingHit } from "./everywhere";
import { FilesTool } from "./FilesTool";
import { noFind, type FindState } from "./find";
import { FindInFiles } from "./FindInFiles";
import { Glass } from "./Glass";
import { keepFocus, takeKey, textHasKeys } from "./input";
import { Island } from "./Island";
import { AskFace, DoneFace } from "./IslandFaces";
import { askKey } from "./islandNews";
import { Kept, keptElement } from "./Kept";
import { commandFor, DoubleShift, keyOf, leaves, windowKey, type Command } from "./keys";
import { isOpen, layoutSetting, move as moveView, readLayout, resize, serves, slotOf, toggle, type Layout, type Sizes } from "./layout";
import { colourOf, marksOf } from "./marks";
import { checkoutName, folders, neighbor, questionIn, reachOf, shortDir, stateCounts, tabTitle, workingText } from "./model";
import { NewAgent } from "./NewAgent";
import { NewSession } from "./NewSession";
import { Menu, Overlay, type MenuItem, type Point } from "./popup";
import { contextOf, isWritten, noDraft, projectFor, readDraft, type Draft } from "./newNote";
import type { PlaceRowsProps } from "./PlaceRows";
import { placeText } from "./placeText";
import { wails } from "./platform";
import { TerminalPool } from "./pool";
import { ProjectMarks } from "./ProjectMark";
import { routeShellKey, terminalInput, withheld, type KeyOwner, type ShellKey } from "./shellKeys";
import { Rail } from "./Rail";
import { Recent, type FileAt } from "./Recent";
import { Region } from "./Region";
import { SearchBar } from "./SearchBar";
import { SearchEverywhere } from "./SearchEverywhere";
import { Settings } from "./settings";
import { pageSettings, settingsFor } from "./pageSettings";
import { placeOfShell, tabName } from "./shells";
import { ShellsTool } from "./ShellsTool";
import { frame, pageStands } from "./start";
import { store, stored } from "./stored";
import { useShells } from "./useShells";
import { useWritten } from "./useWritten";
import { orderOf, writerLabel, writersIn } from "./written";
import { orderSessionClass, type Writes } from "./WrittenOrder";
import { valueOf, valueText } from "./settingDefs";
import { SettingsFile } from "./SettingsFile";
import { SettingsPlace } from "./SettingsPlace";
import { applyTheme, chosenTheme, glassTone, standardThrough } from "./theme/apply";
import { keepLook } from "./theme/lastLook";
import { hueOf } from "./theme/oklch";
import { themeEditor } from "./editor/theme";
import { BottomPanel, Side, under, useSlotDrag, ViewKeys, type FrameOf, type SlotPlace, type ViewCommands } from "./Slots";
import { SetupPage } from "./SetupPage";
import { Strip } from "./Strip";
import { SwitchProject } from "./SwitchProject";
import { AddProject } from "./AddProject";
import { MakeAgent, RemoveAgent } from "./AgentDialogs";
import { DeleteCard } from "./DeleteCard";
import { Paper } from "./CardWays";
import { Bringing, type BringingDone } from "./bringing";
import { EmptyRoom } from "./EmptyRoom";
import { ImportProjects } from "./ImportProjects";
import { addProjectText } from "./folders";
import { agentsOnly, restartsDue } from "./restart";
import { RestartDialog } from "./RestartDialog";
import { SendDialog } from "./SendDialog";
import { ShareDialog } from "./ShareDialog";
import { RoomBar } from "./RoomBar";
import { agentMenu, beside, finishedMenu, sessionMenu, type SessionCommand } from "./sessionMenu";
import { setCurrentLook, terminalTheme, type AttachedTerminal, type AttachState, type TerminalLook } from "./terminal";
import { PastPage, type FocusPast } from "./PastPage";
import { PastSessionPage } from "./PastSessionPage";
import { Transcript } from "./Transcript";
import { foldersGroup, liveIn, ownerOf, projectOfAgent, rowOfSession, treeView } from "./tree";
import { agentsGroup, agentsSession, codePlace, boardSource, currentGroup, currentSession, escapeOf, followedPlace, groups, initial, placeIn, projectPlace, reduce, roomOf, shownSession, viewPlace, type ProjectPlace } from "./ui";
import { useAgentsTree } from "./useAgentsTree";
import { useBoard, type NewNote } from "./useBoard";
import { useConfigRoom } from "./useConfigRoom";
import { GlassOfWindow } from "./useGlass";
import { useElsewhere } from "./useElsewhere";
import { useIslandNews } from "./useIslandNews";
import { MapView } from "./MapView";
import { MovedStrip } from "./MovedStrip";
import type { Rising } from "./useTreeMotion";
import { useLook } from "./useLook";
import { useSetup } from "./useSetup";
import { UsagesDialog } from "./UsagesDialog";
import { slotNames, slots, titled, viewOf, type Slot, type ViewId } from "./views";
import { heldOf } from "./waiting";
import { WindowGlass } from "./windowGlass";
import { ClickFace, WorkList } from "./WorkList";

const params = readParams();
const core = new Core(params.address, wails.locateCore);
const windowGlass = new WindowGlass(frame, wails.glass);

/** Where the page keeps the selected group, for the next window. */
const groupKey = "booster.group";
/** Where the page keeps the draft of a new note, and the Project of the last one. */
const draftKey = "booster.noteDraft";
const noteProjectKey = "booster.noteProject";
/** Where the page keeps the folded groups of the Agents tree. */
const foldedKey = "booster.agentsFolded";
/** The tree shows the recent past sessions: "1" or nothing. The core's settings file does not have it, since an older build would refuse the whole file. */
const recentPastKey = "booster.recentPast";

const noProjects: Project[] = [];
const noResults: WaitingResult[] = [];
const noOffers: Offer[] = [];
const noFinished: FinishedSession[] = [];

/** The folded groups of the Agents tree: Folders alone before the Operator folds one. */
function storedFolded(): ReadonlySet<string> {
  try {
    const groups: unknown = JSON.parse(stored(foldedKey));
    if (Array.isArray(groups)) return new Set(groups.map(String));
  } catch {
    // nothing kept yet
  }
  return new Set([foldersGroup]);
}

/** The cards have the keys, on the Board, in the Cards view or in the open card, and no field in them has. */
function onTheBoard(): boolean {
  const at = document.activeElement;
  return !at?.matches("input, textarea") && !!at?.closest(".board-place, .board-sheet, .cards-tool");
}

/** The Shells view has the keys: a shell in it, its tabs or its offer. */
function keysInShells(): boolean {
  return !!document.activeElement?.closest(".shells-tool");
}

/** The page of the window, whose glass goes to all that floats over it. */
export function App() {
  return (
    <GlassOfWindow.Provider value={windowGlass}>
      <WindowPage />
    </GlassOfWindow.Provider>
  );
}

/**
 * The window: the strip with the island, the views in their slots on both sides
 * and in the bottom panel, and in the well the Board, the Overview of every
 * Project, Settings, or one of two rooms: the terminal of the Agent's main
 * session, or of the session in its place, or the code of that session's
 * checkout. Closing the window leaves the sessions running in the core.
 */
function WindowPage() {
  const [ui, dispatch] = useReducer(reduce, undefined, () => initial(stored(groupKey), params.session));
  const [connected, setConnected] = useState(true);
  const [retryAt, setRetryAt] = useState<number | null>(null);
  const [unreachable, setUnreachable] = useState("");
  const [attach, setAttach] = useState<Record<string, AttachState>>({});
  const [error, setError] = useState("");
  /** The note that is not saved yet. The box draws what is typed, and the window has nothing to draw for it. */
  const draft = useRef<Draft | null>(null);
  draft.current ??= readDraft(stored(draftKey));
  const keepDraft = useCallback((d: Draft) => {
    draft.current = d;
    store(draftKey, isWritten(d) ? JSON.stringify(d) : "");
  }, []);
  /** The terminals and the editor draw themselves in elements that outlive a region's fault. */
  const [terminals] = useState(() => keptElement("terminals"));
  const [editorHost] = useState(() => keptElement("monaco"));
  const pool = useRef<TerminalPool | null>(null);
  const events = useRef<Events | null>(null);
  const [code] = useState(() => new CodeRoom(core, monacoEditors(core)));
  const codeState = useSyncExternalStore(code.subscribe, code.snapshot);
  const [ask] = useState(() => new AskWatch(core));
  const askState = useSyncExternalStore(ask.subscribe, ask.snapshot);
  /** Code that the next question asks about, in a new thread of its checkout. */
  const [askQuote, setAskQuote] = useState<{ dir: string; quote: AskQuote } | null>(null);
  /** Changes each time the drawer of Ask about code is to take the keys. */
  const [askFocus, setAskFocus] = useState(0);
  /** The answers kept as notes, by turnKey; the window keeps them while the drawer closes and opens. */
  const [askKept, setAskKept] = useState<ReadonlySet<string>>(() => new Set());
  const [doubleShift] = useState(() => new DoubleShift());
  const [settings] = useState(() => new Settings({ put: (key, value) => core.putSetting(key, value), remove: (key) => core.removeSetting(key) }));
  const prefs = useSyncExternalStore(settings.subscribe, settings.snapshot);
  /** The settings that the page itself follows. */
  const page = useMemo(() => pageSettings(prefs.settings), [prefs.settings]);
  /** The themes, once the core sent them. */
  const [themes, setThemes] = useState<ThemesState | null>(null);
  const theme = useMemo(() => chosenTheme(themes?.themes ?? [], page.theme), [themes, page.theme]);
  /** The last find in files, which the next Ctrl+Shift+F shows again. */
  const lastFind = useRef<FindState>(noFind);
  const keepFind = useCallback((s: FindState) => {
    lastFind.current = s;
  }, []);

  const shown = shownSession(ui);
  /** The session that the Operator sees and that has the keys: the map covers the one that is shown. */
  const seen = ui.map ? null : shown;
  const group = currentGroup(ui);
  const room = roomOf(ui);
  /** The past sessions that cover the place; the views beside it stay the place's. */
  const past = ui.past;
  const inCode = room === "code" && !past;
  const onOverview = ui.view === "overview" && !past;
  const onBoard = ui.view === "board" && !past;
  /** An undone note is in the note box again, with a draft that began since. */
  const takenBack = useCallback((note: NewNote) => {
    const d = draft.current!;
    keepDraft(isWritten(d) ? { ...note, title: note.title || d.title, text: [note.text, d.text].filter(Boolean).join("\n\n") } : note);
    dispatch({ type: "dialog", dialog: { kind: "note" } });
  }, [keepDraft]);
  const cardSource = useMemo(() => boardSource(ui.feed, ui.group), [ui.feed, ui.group]);
  const measure = useCallback(() => pool.current!.measure(), []);
  const board = useBoard({ core, state: ui.board, source: cardSource, dispatch, size: measure, asks: ui.dialog?.kind === "share", onTakenBack: takenBack });
  const searches = ui.dialog?.kind === "everywhere";
  const { readArchive } = board;
  useEffect(() => {
    if (searches) readArchive(); // Search Everywhere finds its cards too
  }, [searches, readArchive]);
  const onSettings = ui.view === "settings" && !past;
  const onSetup = ui.view === "setup" && !past;
  /** The files that Settings edits, and the one on the screen. */
  const config = useConfigRoom(core, onSettings, themes);
  const editingConfig = config.file !== null;
  /** A page is in the well: it is light in a light theme, where the terminal and the code stay dark. */
  const onPage = !!past || onOverview || onBoard || onSetup || (onSettings && !editingConfig);
  /** The checkout the code room shows, while it is on the screen. */
  const codeAt = codePlace(ui);
  /** The checkout of the Project on the screen, in either room, and its changes once the core sent them. */
  const projectAt = projectPlace(ui);
  /** Where the views are, and which are open in the place on the screen. */
  const layout = useMemo(() => readLayout(prefs.settings.layout), [prefs.settings.layout]);
  const slotPlace = viewPlace(ui);
  const shows = (id: ViewId) => isOpen(layout, slotPlace, id, !!projectAt);
  /** The agents' sessions; the Operator's shells are in the Shells view. */
  const sessions = useMemo(() => ui.feed?.sessions ?? [], [ui.feed]);
  /** The ones that finished their work, while the tree keeps their rows. */
  const finished = useMemo(() => ui.feed?.finished ?? noFinished, [ui.feed]);
  const projectMarks = useMemo(() => marksOf(ui.feed?.projects ?? noProjects), [ui.feed]);
  const everySession = useMemo(() => [...sessions, ...ui.shells], [sessions, ui.shells]);
  /** The tree shows the recent past sessions of each Agent. */
  const [recentPast, setRecentPast] = useState(() => stored(recentPastKey) === "1");
  useEffect(() => store(recentPastKey, recentPast ? "1" : ""), [recentPast]);
  const closeElsewhere = useCallback(() => dispatch({ type: "dialog", dialog: null, only: "elsewhere" }), []);
  const away = useElsewhere({ core, open: ui.dialog?.kind === "elsewhere" ? ui.dialog.work : null, sessions, onClose: closeElsewhere });
  /** The core's Agents tree, which the Agents and Activity views, the agents' room, the Overview and Switch Project share. */
  const agents = useAgentsTree(core, prefs.ready && (ui.map || room === "agents" || onOverview || onSetup || shows("agents") || shows("activity") || ui.dialog?.kind === "switch"), connected, ui.feed, recentPast, worksThere(away.state));
  const tree = useMemo(() => agents.tree && treeView(agents.tree, sessions, finished, ui.feed?.projects), [agents.tree, sessions, finished, ui.feed?.projects]);
  /** The Overview read kalfa again, so the core has the tree's part of it too. */
  const readTree = useCallback(() => agents.read(false), [agents.read]);
  const setup = useSetup(core, onSetup, ui.feed, () => agents.read(true));
  const agentChanged = useCallback(
    (change: AgentChange, gone: boolean) => {
      agents.took(change, gone);
      if (onSetup) void setup.again();
    },
    [agents.took, onSetup, setup.again],
  );
  const agentCame = useCallback((change: AgentChange) => agentChanged(change, false), [agentChanged]);
  const groupProject = ui.feed?.projects.find((p) => p.name === ui.group);
  const groupOwner = agents.tree && groupProject ? ownerOf(agents.tree, groupProject) : undefined;
  const setupFocus = useRef<() => void>(null);
  const isNew = ui.feed?.projects.length === 0;
  const setupAsked = useRef(false);
  useEffect(() => {
    if (!ui.feed || setupAsked.current) return;
    setupAsked.current = true;
    if (!isNew) return;
    core.setupOpens().then(
      (opens) => opens && dispatch({ type: "setup", open: true, first: true }),
      (e: unknown) => console.warn("setup:", e),
    );
  }, [ui.feed, isNew]);
  /** What is unfolded on the Overview, while the window runs. */
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(() => new Set());
  const lastOverview = useRef<Overview | null>(null);
  /** The sessions of the Agent whose room it is, which stays the same on the Overview and in the code room. */
  const crew = useMemo(() => crewOf(tree, agentsGroup(ui), agentsSession(ui)), [tree, ui]);
  const members = useMemo(() => membersOf(crew), [crew]);
  /** The Project whose room it is, when no Agent owns it. */
  const ownProject = crew.agent ? undefined : agentsGroup(ui)?.project?.name;
  /** Whose questions stand on top of the Activity feed: the sessions of the Agent or the Project, or those of Folders. */
  const followed = useMemo(() => (crew.agent || ownProject !== undefined || !tree ? members : liveIn(tree.folders.rows)), [crew, ownProject, tree, members]);
  const mainId = crew.main?.id ?? "";
  useEffect(() => dispatch({ type: "main", id: mainId }), [mainId]);
  const [folded, setFolded] = useState(storedFolded);
  /** The Agents view is to take the keys, once it is there. */
  const [treeKeys, setTreeKeys] = useState(false);
  const treeKeysTaken = useCallback(() => setTreeKeys(false), []);
  useEffect(() => store(foldedKey, JSON.stringify([...folded])), [folded]);
  /** The checkout whose files the window shows: the code room's, or the one of a Files or Changes view in the agents' room. */
  const treeAt = inCode || shows("files") || shows("changes") ? projectAt : null;
  const checkout = treeAt ? checkoutOf(codeState.code, treeAt.dir) : emptyCheckout;
  /** How the island and Ask about code name the checkout of the Project on the screen. */
  const codeWhere = projectAt ? whereOf(projectAt) : "";
  const watching = treeAt ? watchedFolders(checkout).join("\n") : "";
  const changes = changesAt(codeState.changes, projectAt?.dir);
  const changeTotals = changes && totals(changes);
  /** What the agents wrote in the checkout on the screen, while Files or Changes shows it. */
  const showsWrites = shows("files") || shows("changes");
  const written = useWritten(core, showsWrites ? projectAt : null, sessions, changes, checkout.tree.entries);
  /** Written order as its switch left it, in both views; null until it is used, and again when its setting changes. */
  const [switched, setSwitched] = useState<boolean | null>(null);
  useEffect(() => setSwitched(null), [page.writtenOrder]);
  const ordered = switched ?? page.writtenOrder;
  /** The session that the Operator chose in the bar. */
  const [orderPick, setOrderPick] = useState<string | null>(null);
  const inGroup = currentSession(ui)?.id ?? null;
  const order = useMemo(() => (ordered && written ? orderOf(written, sessions, orderPick, inGroup) : null), [ordered, written, sessions, orderPick, inGroup]);
  const transcript = ui.transcript;
  /** The transcript's turns, which take the keys in the terminal's place. */
  const transcriptList = useRef<HTMLDivElement>(null);
  /** Gives the keys to the map, while it stands. */
  const mapFocus = useRef<(() => void) | null>(null);
  const foldMap = useCallback(() => dispatch({ type: "map", open: false }), []);
  /** Gives the keys to the past sessions on the screen: to the list or to the open one, which say how. */
  const pastFocus = useRef<FocusPast>(undefined);
  const pastShown = past && (past.session ?? "the list");
  const shellsOpen = prefs.ready && shows("shells");
  const shells = useShells({
    core,
    platform: wails,
    shells: ui.feed && ui.shells,
    projects: ui.feed?.projects ?? noProjects,
    home: params.home,
    followed: followedPlace(ui, params.home),
    open: shellsOpen,
    onError: setError,
  });
  const { terminals: shellTerminals, takeKeys: shellsTakeKeys, pick: pickShell, openHere: openShellHere, follow: followShells } = shells;
  const shownShell = shells.shown.shell;
  /** The Shells view had the keys last, which a dialog over the window does not change: it gets them back. */
  const inShells = useRef(false);
  /** The scrollback search of the shown shell is open. */
  const [shellSearch, setShellSearch] = useState(false);

  /** Opens the work of the other machines, at one of them. */
  const openElsewhere = (work = away.state.works[0]) => work && dispatch({ type: "dialog", dialog: { kind: "elsewhere", work: workKey(work) } });

  useEffect(() => {
    const e = new Events(core, {
      feed: (feed) => dispatch({ type: "feed", feed }),
      show: (id) => dispatch({ type: "session", id }),
      connected: (yes) => {
        setConnected(yes);
        if (yes && document.hasFocus()) e.active();
      },
      retry: setRetryAt,
      unreachable: setUnreachable,
      files: (changes) => code.changed(changes),
      changes: (changes) => code.changes(changes),
      settings: (state) => {
        settings.take(state);
        config.room.changed({ dir: configPlace.dir, all: true });
      },
      themes: (state) => {
        setThemes(state);
        config.room.changed({ dir: configPlace.dir, all: true });
      },
      elsewhere: away.take,
    });
    events.current = e;
    return () => e.close();
  }, []);

  const { glass } = useLook(frame);
  const settingDefs = settingsFor(glass);
  const through = glass ? page.through : standardThrough;

  // The theme on the page, then in the editor and the terminals, which read it from the page. The glass alone takes the colour of the Agent.
  // Until the core sends the themes the window has the look of the last one (start.ts).
  const mark = room && !past && !ui.map ? projectMarks.get((crew.agent ? projectOfAgent(crew.agent) : ownProject) ?? "") : undefined;
  const hue = mark ? hueOf(colourOf(mark).ground) : null;
  useLayoutEffect(() => {
    if (theme) applyTheme(document.documentElement, theme, hue, through);
  }, [theme, hue, through]);
  useEffect(() => {
    if (theme) wails.tone(glassTone(theme, hue, through));
  }, [theme, hue, through]);
  useEffect(() => {
    if (theme) keepLook(theme, through);
  }, [theme, through]);
  useLayoutEffect(() => {
    themeEditor().catch((e: unknown) => setError(`The editor cannot take the theme ${theme?.name ?? ""}: ${e instanceof Error ? e.message : String(e)}`));
  }, [theme]);

  useLayoutEffect(() => {
    const look: TerminalLook = { theme: terminalTheme(theme?.terminal ?? {}), fontSize: page.terminalFontSize, scrollback: page.scrollback };
    if (pool.current) pool.current.setLook(look);
    else setCurrentLook(look);
    shellTerminals.setLook(look);
  }, [theme, page.terminalFontSize, page.scrollback, shellTerminals]);

  const complete = themes !== null && prefs.ready && ui.feed !== null;
  useEffect(() => {
    if (complete) void pageStands();
  }, [complete]);

  useEffect(() => {
    for (const r of [code, config.room]) r.setPrefs({ autosave: page.autosave, serverIdle: page.serverIdle });
  }, [code, config.room, page.autosave, page.serverIdle]);

  useEffect(() => {
    const p = new TerminalPool(terminals, core, wails, (id, s) => setAttach((all) => ({ ...all, [id]: s })));
    pool.current = p;
    return () => p.dispose();
  }, []);

  // Undo and redo, which the shell takes before the page: the editor's, the program's, or a text field's.
  const shownKind = shown?.kind;
  useEffect(() => {
    const terminal = (shown: () => AttachedTerminal | undefined, kind: Session["kind"] | undefined): KeyOwner => ({
      take: (k) => {
        const t = shown();
        if (!t?.hasKeys() || !kind) return false;
        const data = terminalInput(kind, k);
        if (data) t.input(data);
        return true;
      },
    });
    const cards: KeyOwner = { take: (k) => k === "undo" && onTheBoard() && board.undo() };
    const owners = [cards, { take: (k: ShellKey) => code.edit(k) || config.room.edit(k) }, terminal(() => pool.current?.shown(), shownKind), terminal(shellTerminals.shown, "shell")];
    return wails.onShellKey((key) => routeShellKey(key, owners, (k) => document.execCommand(k)));
  }, [code, config.room, shownKind, shellTerminals, board.undo]);
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (shownKind && withheld(shownKind, ev) && pool.current?.shown()?.hasKeys()) takeKey(ev);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [shownKind]);

  useEffect(() => {
    const onFocus = (ev: FocusEvent) => {
      const at = ev.target instanceof Element ? ev.target : null;
      if (at?.closest(".window") && !at.closest(".map")) inShells.current = at.closest(".shells-tool") !== null;
    };
    window.addEventListener("focusin", onFocus);
    return () => window.removeEventListener("focusin", onFocus);
  }, []);

  // Another session or room that the Operator chose takes the keys from the Shells view; one that shows because a session ended does not.
  const before = useRef({ session: null as string | null, room });
  useLayoutEffect(() => {
    const { session, room: from } = before.current;
    before.current = { session: shown?.id ?? null, room };
    const ended = session !== null && !sessions.some((s) => s.id === session);
    if (room && (room !== from || (shown && shown.id !== session && !ended))) inShells.current = false;
  }, [shown, room, sessions]);
  // So does the Board, whose cards are for the keys.
  useLayoutEffect(() => {
    if (onBoard) inShells.current = false;
  }, [onBoard]);

  useLayoutEffect(() => {
    pool.current?.sync(sessions.map((s) => s.id), shown?.id ?? null, !inShells.current);
  }, [sessions, shown?.id]);

  useEffect(() => {
    if (ui.feed) store(groupKey, ui.group);
  }, [ui.feed, ui.group]);

  // The code room saves the checkout it leaves and looks at the one whose files the window shows.
  useLayoutEffect(() => code.show(treeAt && { project: treeAt.project, dir: treeAt.dir }), [code, treeAt?.project, treeAt?.dir]);

  // Monaco loads the first time the code room shows.
  useEffect(() => {
    if (inCode) code.start(editorHost);
  }, [code, inCode, editorHost]);

  // The core reports changes only in the folders that the window shows.
  useEffect(() => {
    events.current?.watch(treeAt ? { project: treeAt.project, dir: treeAt.dir, folders: watching.split("\n") } : { project: "", dir: "", folders: [] });
  }, [treeAt?.project, treeAt?.dir, watching]);

  // Ask about code watches the thread of the checkout of the Project on the screen.
  const askAt = shows("ask") ? projectAt : null;
  useEffect(() => ask.watch(askAt && { project: askAt.project, dir: askAt.dir }), [ask, askAt?.project, askAt?.dir]);
  useEffect(() => () => ask.dispose(), [ask]);

  // The core sends the changes of the Project's checkout on the screen, in either room.
  useEffect(() => {
    events.current?.changes(projectAt ? { project: projectAt.project, dir: projectAt.dir } : null);
  }, [projectAt?.project, projectAt?.dir]);

  // Edits are saved before the window closes, and when it loses the keys.
  useEffect(() => wails.onClosing(() => saveBoth(code, config.room)), [code, config.room]);
  useEffect(() => {
    const save = () => {
      code.blurred();
      config.room.blurred();
    };
    window.addEventListener("blur", save);
    return () => {
      window.removeEventListener("blur", save);
      code.dispose();
    };
  }, [code, config.room]);

  // Recent keeps the files that the code room shows.
  // A file outside the checkout is a library's, as a definition leads to one: not the Operator's own.
  const shownFile = codeAt && checkout.active && !isOutside(checkout.active) ? checkout.active : null;
  useEffect(() => {
    if (codeAt && shownFile) core.recordFile(codeAt.project, codeAt.dir, shownFile).catch((e: unknown) => console.warn("recent:", e));
  }, [codeAt?.project, codeAt?.dir, shownFile]);

  // The core does not notify about the session that the Operator looks at.
  useEffect(() => {
    const tell = () => events.current?.focus(document.hasFocus() ? (seen?.id ?? "") : "");
    const back = () => {
      tell();
      events.current?.active();
      events.current?.refresh();
    };
    tell();
    window.addEventListener("focus", back);
    window.addEventListener("blur", tell);
    return () => {
      window.removeEventListener("focus", back);
      window.removeEventListener("blur", tell);
    };
  }, [seen?.id]);

  // A search of usages, which the editor starts, opens the island.
  const usagesId = codeState.usages?.id;
  useEffect(() => {
    if (usagesId !== undefined) dispatch({ type: "dialog", dialog: { kind: "usages" } });
  }, [usagesId]);

  /** Gives the keys to the place: to the map over it, to its session's program, to the editor, or to the Board. */
  const keysToRoom = useCallback(() => {
    if (ui.map) mapFocus.current?.();
    else if (pastShown) pastFocus.current?.();
    else if (inCode) code.focus();
    else if (onBoard) board.focus();
    else if (onSetup) setupFocus.current?.();
    else if (editingConfig) config.room.focus();
    else if (transcript) transcriptList.current?.focus();
    else pool.current?.shown()?.focus();
  }, [ui.map, pastShown, inCode, code, onBoard, board.focus, onSetup, editingConfig, config.room, transcript]);
  /** Gives the keys back to what had them: the open card, the shell, or the room. */
  const keysBack = useCallback(() => {
    if (board.sheet.current) board.focus();
    else if (ui.map || !inShells.current || !shellTerminals.focus()) keysToRoom();
  }, [ui.map, shellTerminals, keysToRoom, board.sheet, board.focus]);

  // A dialog, the search, the map or a transcript that closes gives the keys back, and a map or a transcript that opens takes them.
  useEffect(() => {
    if (!ui.dialog && !ui.search) keysBack();
  }, [ui.dialog, ui.search, shown?.id, keysBack]);

  // The shell that had the keys ended: the one in its place takes them, else the room.
  const settled = !shells.starting;
  useEffect(() => {
    if (settled && inShells.current && shellsOpen && document.activeElement === document.body) keysBack();
  }, [shownShell?.id, settled, shellsOpen, keysBack]);

  // The search is of one shell.
  useEffect(() => setShellSearch(false), [shownShell?.id, shellsOpen]);

  const attempt = useCallback((what: Promise<unknown>) => {
    setError("");
    what.catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  /** Writes a setting. A settings file with a fault refuses it, which the file's own banner says. */
  const writeSetting = useCallback(
    (what: Promise<unknown>) =>
      attempt(
        what.catch((e: unknown) => {
          if (!(e instanceof CoreError && e.status === 409)) throw e;
        }),
      ),
    [attempt],
  );
  /** Writes the layout; the window shows it at once. */
  const changeLayout = useCallback(
    (next: Layout) => {
      if (next !== layout) writeSetting(settings.set("layout", layoutSetting(next)));
    },
    [layout, settings, writeSetting],
  );
  /** Opens a view in the place on the screen, or folds it; without shown, the other way. From the map, which covers the views, the way leads to the view. */
  const toggleView = useCallback(
    (id: ViewId, shown: boolean | undefined = ui.map || undefined) => {
      if (serves(id, !!projectAt)) changeLayout(toggle(layout, slotPlace, id, shown));
      dispatch({ type: "map", open: false });
    },
    [layout, slotPlace, projectAt, changeLayout, ui.map],
  );
  const resetLayout = useCallback(() => writeSetting(settings.remove("layout")), [settings, writeSetting]);
  /** Edits a file of the config folder in Settings, over whatever the window shows. */
  const openConfig = useCallback(
    (path: string) => {
      dispatch({ type: "settings", open: true });
      attempt(config.open(path));
    },
    [config.open, attempt],
  );
  /** Makes a theme from another, puts it in use and opens its file. */
  const makeTheme = (from: string, name: string) =>
    attempt(
      core.makeTheme(from, name).then(({ id, path }) => {
        writeSetting(settings.set("theme", id));
        openConfig(path);
      }),
    );
  /** Shows a setting in the list of Settings. */
  const showSetting = (key: string) => {
    void config.back();
    dispatch({ type: "settings", open: true, setting: key });
  };
  const openNew = useCallback((groupName: string, dir?: string) => {
    events.current?.refresh(); // a worktree may be new
    dispatch({ type: "dialog", dialog: { kind: "new", group: groupName, dir } });
  }, []);

  /** Opens Add a Project, its field on a typed name or path. */
  const openAdd = useCallback(
    (typed = "") => dispatch({ type: "dialog", dialog: { kind: "addProject", first: addProjectText(typed, ui.feed?.projects.map((p) => p.dir) ?? [], params.home) } }),
    [ui.feed, params.home],
  );
  const openNewAgent = useCallback(
    () => dispatch({ type: "dialog", dialog: { kind: "newAgent", first: addProjectText("", ui.feed?.projects.map((p) => p.dir) ?? [], params.home) } }),
    [ui.feed, params.home],
  );
  const offers = ui.feed?.offers ?? noOffers;
  /** The Project whose repository has a key. */
  const projectWithKey = (key: string) => ui.feed?.projects.find((p) => p.worktrees?.[0]?.key === key)?.name;
  const bringing = useRef(new Bringing());
  const namesNow = useRef<string[]>([]);
  namesNow.current = ui.feed?.projects.map((p) => p.name) ?? [];
  /** Opens the repositories of kalfa's Agents that are no Project here. */
  const openOffers = useCallback((key?: string, onDone?: BringingDone) => {
    bringing.current.begin(namesNow.current, onDone);
    dispatch({ type: "dialog", dialog: { kind: "offers", key } });
  }, []);
  const [imported, setImported] = useState("");
  const openImport = useCallback(
    (onDone: BringingDone = (names) => setImported(names[0] ?? "")) => {
      bringing.current.begin(namesNow.current, onDone);
      dispatch({ type: "dialog", dialog: { kind: "importProjects", first: addProjectText("", ui.feed?.projects.map((p) => p.dir) ?? [], params.home) } });
    },
    [ui.feed, params.home],
  );
  const bringsIn = ui.dialog?.kind === "offers" || ui.dialog?.kind === "importProjects";
  useEffect(() => {
    if (!bringsIn) bringing.current.end(namesNow.current);
  }, [bringsIn]);
  useEffect(() => {
    if (!imported || !ui.feed?.projects.some((p) => p.name === imported)) return;
    setImported("");
    dispatch({ type: "group", key: imported });
  }, [imported, ui.feed]);
  /** A Project just added: the window shows it and opens New session as soon as the feed has it. */
  const [added, setAdded] = useState("");
  useEffect(() => {
    if (!added || !ui.feed?.projects.some((p) => p.name === added)) return;
    if (ui.group !== added || ui.view !== "sessions" || roomOf(ui) !== "agents") {
      dispatch({ type: "group", key: added });
      dispatch({ type: "room", room: "agents" });
      return;
    }
    setAdded("");
    openNew(added);
  }, [added, ui, openNew]);

  const [made, setMade] = useState("");
  const hasMade = !!made && !!ui.feed?.sessions.some((s) => s.id === made && s.project);
  useEffect(() => {
    if (!hasMade) return;
    setMade("");
    dispatch({ type: "session", id: made });
  }, [made, hasMade]);

  /** Ends a session; when its agent works or waits, or a command runs in the shell, after a yes. */
  const close = useCallback(
    (s: Session) => attempt(closeQuestion(s, core).then((question) => (question ? dispatch({ type: "dialog", dialog: question }) : core.close(s.id)))),
    [attempt],
  );

  /** The session whose name is a field now: in its row of the tree, else in the room's bar while it is on the screen; a shell's in its tab. */
  const renaming = ui.dialog?.kind === "rename" ? ui.dialog.session : null;
  const inTree = useCallback((id: string) => isOpen(layout, slotPlace, "agents", false) && hasRow(tree, folded, id), [layout, slotPlace, tree, folded]);
  const renamedInTree = renaming !== null && inTree(renaming);
  const renamedInShells = shellsOpen && ui.shells.some((s) => s.id === renaming);
  const renameNowhere = renaming !== null && !renamedInTree && !renamedInShells && renaming !== shown?.id;
  useEffect(() => {
    if (renameNowhere) dispatch({ type: "dialog", dialog: null, only: "rename" });
  }, [renameNowhere]);

  /** The rename ends: a changed name goes to the core. */
  const renamed = (id: string, name: string | null) => {
    dispatch({ type: "dialog", dialog: null, only: "rename" });
    const s = everySession.find((s) => s.id === id);
    const next = name?.trim();
    if (s && next !== undefined && next !== (s.name ?? "")) attempt(core.rename(id, next));
  };

  /** The commands of a session's menu. */
  const sessionCommand = (s: Session, c: SessionCommand) => {
    dispatch({ type: "dialog", dialog: null });
    switch (c) {
      case "bringBack":
        return attempt(bringBack(s.id));
      case "rename":
        if (s.kind !== "shell" && !inTree(s.id)) dispatch({ type: "session", id: s.id }); // the bar has the field
        dispatch({ type: "map", open: false });
        return dispatch({ type: "dialog", dialog: { kind: "rename", session: s.id } });
      case "close":
        return close(s);
      case "new": {
        const { group, dir } = beside(s);
        return openNew(group, dir);
      }
      case "removeAgent":
        return s.kalfaAgent && dispatch({ type: "dialog", dialog: { kind: "removeAgent", agent: s.kalfaAgent } });
    }
  };

  /** Writes a new note: the draft as it was, or a new one about what the window shows now. */
  const openNote = useCallback(() => {
    if (ui.dialog?.kind === "note") return;
    const place = ui.map ? null : codePlace(ui);
    const path = place && code.checkout()?.active;
    const file = place && path ? { path, dir: place.dir } : undefined;
    if (!isWritten(draft.current!)) {
      const about = (ui.view === "board" && ui.board.project) || ui.group;
      keepDraft({ ...noDraft, project: projectFor(about, stored(noteProjectKey), ui.feed?.projects ?? []), context: contextOf(ui.view, seen, params.home, file), of: (file ? place?.project : seen?.project) ?? "" });
    }
    dispatch({ type: "dialog", dialog: { kind: "note" } });
  }, [ui, seen, code, keepDraft]);

  /** Closes a file's tab once its edits are saved; one whose edits cannot be saved asks first. */
  const closeFile = useCallback(
    (path: string | null) => {
      const dir = codePlace(ui)?.dir;
      if (!path || !dir) return;
      void code.close(path).then((r) => r === "unsaved" && dispatch({ type: "dialog", dialog: { kind: "closeFile", dir, path } }));
    },
    [ui, code],
  );

  /**
   * Shows a file of any Project's checkout in the code room, as it is, at a
   * spot, or as its review. A session in that checkout is chosen with it,
   * unless the room shows the checkout already.
   */
  const openFile = useCallback(
    (f: FileAt, how: { review?: boolean; at?: Spot } = {}) => {
      const group = groups(ui).find((g) => g.key === f.project);
      const reach = group && reachOf(group, placeIn(ui, group).dir, f.dir);
      if (!group || !reach) {
        setError(group ? `${f.path} is in ${shortHome(f.dir)}, which is no checkout of ${f.project} any more.` : `The Project ${f.project} is not there any more.`);
        return;
      }
      dispatch({ type: "code", group: group.key, ...reach });
      code.show({ project: f.project, dir: f.dir }); // at once, so that the file opens in it
      void (how.review ? code.review(f.path) : code.open(f.path, how.at));
    },
    [ui, code],
  );

  /** Opens the review of the checkout's changes from the agents' room: its first file in the code room, with Changes beside it. */
  const reviewAll = () => {
    const first = changes && firstToReview(changes);
    dispatch({ type: "room", room: "code" });
    changeLayout(toggle(layout, "code", "changes", true));
    if (!projectAt || !first) return;
    code.show({ project: projectAt.project, dir: projectAt.dir }); // at once, so that the review opens in it
    void code.review(first);
  };

  /** Puts a Project at its new place at once; a refused move reads the core's order again. */
  const move = useCallback(
    (name: string, to: number) => {
      dispatch({ type: "move", name, to });
      attempt(
        core.moveProject(name, to).catch((e: unknown) => {
          events.current?.refresh();
          throw e;
        }),
      );
    },
    [attempt],
  );

  const create = (kind: AgentKind, dir: string, prompt: string) => {
    const sent = ui.dialog?.kind === "new" ? ui.dialog.cards : undefined;
    dispatch({ type: "dialog", dialog: null });
    const size = pool.current!.measure();
    const started = sent ? core.startCards(sent, kind, dir, size).then((r) => r.session) : core.create(kind, dir, size, prompt);
    attempt(started.then((s) => dispatch({ type: "session", id: s.id })));
  };

  /** The Agents whose main session starts now, by name. */
  const [opening, setOpening] = useState<ReadonlySet<string>>(() => new Set());
  /** Shows an Agent's main session, which the core starts when none lives; the banner says why none can. */
  const openAgent = useCallback(
    (name: string) => {
      if (opening.has(name)) return;
      setOpening((all) => new Set(all).add(name));
      const opened = core.openAgent(name, pool.current!.measure()).then((s) => dispatch({ type: "session", id: s.id }));
      attempt(opened.finally(() => setOpening((all) => new Set([...all].filter((a) => a !== name)))));
    },
    [opening, attempt],
  );
  /** A session picked in the tree. */
  const openSession = (id: string) => {
    dispatch({ type: "session", id });
    if (id === shown?.id) keysToRoom(); // another session takes the keys when it shows
  };
  const bringBack = (id: string) => core.bringBack(id, pool.current!.measure()).then((s) => dispatch({ type: "session", id: s.id }));
  const showProject = (name: string) => {
    dispatch({ type: "group", key: name });
    dispatch({ type: "room", room: "agents" });
    if (!sessions.some((s) => s.project === name)) openNew(name);
  };
  /** Takes the row of a finished session out of the tree. */
  const takeAway = (id: string) => attempt(core.takeAway(id));
  /**
   * A finished session has no terminal to show, so the Operator comes to the
   * one that got its result, and has seen it then, also when that one is on
   * the screen already. With none, the Agent's main session starts for it; the
   * core takes the row away once that one is looked at.
   */
  const openFinished = (f: FinishedSession) => {
    if (f.for) {
      openSession(f.for);
      takeAway(f.id);
    } else if (f.kalfaAgent) openAgent(f.kalfaAgent);
  };
  /** A Project picked in Switch Project, with the main session of the Agent whose store it is. */
  const openProject = (key: string) => {
    dispatch({ type: "group", key });
    const read = agents.tree ? Promise.resolve(agents.tree) : core.agents(false, false); // a pick can come before the first read
    attempt(
      read.then((tree) => {
        const agent = agentToOpen(tree, key, sessions);
        if (agent) openAgent(agent.name);
      }),
    );
  };

  /**
   * The Agents view from its key, as JetBrains opens a tool window: folded, it
   * opens with the keys; open, it takes them; with them, it folds and gives
   * them back.
   */
  const agentsKey = useCallback(() => {
    if (isOpen(layout, slotPlace, "agents", false) && document.activeElement?.closest(".agents-tool")) {
      toggleView("agents", false);
      return keysBack();
    }
    toggleView("agents", true);
    setTreeKeys(true);
  }, [layout, slotPlace, toggleView, keysBack]);

  /** The Shells view from its key, in the same way; a place with no shell offers one, and the offer takes the keys. */
  const shellsKey = useCallback(() => {
    if (shellsOpen && keysInShells()) {
      inShells.current = false;
      toggleView("shells", false);
      return keysToRoom();
    }
    toggleView("shells", true);
    shellsTakeKeys();
  }, [shellsOpen, toggleView, keysToRoom, shellsTakeKeys]);

  // Search Everywhere and `booster -session` show a shell in its view.
  const shellToShow = useRef<object | null>(null);
  useEffect(() => {
    if (!prefs.ready || !ui.shell || ui.shell === shellToShow.current) return;
    shellToShow.current = ui.shell;
    const shell = ui.shells.find((s) => s.id === ui.shell!.id);
    if (!shell) return;
    toggleView("shells", true);
    pickShell({ place: placeOfShell(shell), shell });
  }, [prefs.ready, ui.shell, ui.shells, toggleView, pickShell]);

  /** Opens the list of the code room's checkouts under its button. */
  const openCheckouts = () => {
    const button = document.querySelector(`.${pickerClass}`)?.getBoundingClientRect();
    if (button) dispatch({ type: "dialog", dialog: { kind: "checkout", x: button.left, y: button.bottom + 4 } });
  };

  /** Opens the list of the sessions that wrote in the checkout, at a point: under the name in the bar of Written order. */
  const openWriters = (at: Point) => dispatch({ type: "dialog", dialog: { kind: "writers", x: at.x, y: at.y } });

  /** Written order in Files and Changes; from Search Everywhere with neither open, it opens Files with the order on. */
  const switchOrder = useCallback(() => {
    if (!showsWrites) toggleView("files", true);
    setSwitched(!showsWrites || !ordered);
  }, [showsWrites, toggleView, ordered]);

  /** Selected code in the code room starts a new question about it; with none, Ask about code opens and takes the keys, or folds. */
  const askAbout = useCallback(() => {
    if (!projectAt) return;
    const selected = inCode ? code.selection() : null;
    if (selected) setAskQuote({ dir: projectAt.dir, quote: selected });
    else if (askAt) {
      toggleView("ask", false);
      return keysBack();
    }
    toggleView("ask", true);
    setAskFocus((n) => n + 1);
  }, [projectAt, inCode, code, askAt, toggleView, keysBack]);

  const toSession = (id: string | null | undefined) => id && dispatch({ type: "session", id });

  /** The ways of picked cards to an agent, as one prompt in the order that they were picked. */
  const sendCards = useCallback((cards: readonly string[]) => cards.length > 0 && dispatch({ type: "dialog", dialog: { kind: "send", cards } }), []);
  // A session has one Project: that of the first card.
  const startCards = useCallback((cards: readonly string[]) => {
    const first = board.find(cards[0]);
    if (first) dispatch({ type: "dialog", dialog: { kind: "new", group: first.project, cards } });
  }, [board.find]);

  /** Opens the archive at the foot of Done. */
  const openArchive = useCallback(() => {
    dispatch({ type: "view", view: "board", open: true });
    if (!isOpenGroup(archiveGroup, ui.board)) board.change({ do: "flip", group: archiveGroup });
    board.goTo(rowKey(archiveGroup), true);
  }, [ui.board, board.change, board.goTo]);

  /** Types the first prompt that waits in a session now. */
  const deliver = useCallback((id: string) => attempt(core.deliverNow(id)), [attempt]);

  /** Takes the mark off a session whose question needs no answer. */
  const dropQuestion = useCallback((id: string) => attempt(core.dropQuestion(id)), [attempt]);

  const pill = useRef<HTMLDivElement>(null);
  const lights = useRef<SVGSVGElement>(null);
  const rising = useRef<Rising>(new Map());
  /** The lights of questions on their way up on the map. */
  const mapAsks = useRef<Rising>(new Map());
  const news = useIslandNews({ feed: ui.feed, shown: seen?.id ?? null, busy: ui.dialog !== null, onMap: ui.map, lights, pill, rising: rising.current, asking: mapAsks.current });
  const askedNow = news.ask?.session;
  /** Goes to the next agent that waits; to the one whose question stands in the island first. */
  const nextWaiting = useCallback(() => dispatch(askedNow ? { type: "session", id: askedNow } : { type: "nextWaiting" }), [askedNow]);

  const run = useCallback(
    (c: Command) => {
      // With the keys in the Shells view, the terminal's commands are the shell's.
      const shell = keysInShells() ? shownShell : undefined;
      const reading = shell === undefined && transcript !== null; // the terminal under a transcript gets nothing
      const terminal = shell === undefined ? pool.current?.shown() : shellTerminals.shown();
      switch (c.do) {
        case "addProject":
          return openAdd();
        case "newAgent":
          return openNewAgent();
        case "importProjects":
          return openImport(onSetup ? (c.onDone ?? staysHere) : c.onDone);
        case "offers":
          return openOffers(undefined, c.onDone);
        case "switch":
          return dispatch({ type: "dialog", dialog: { kind: "switch" } });
        case "new":
          return openNew(ui.group, projectPlace(ui)?.dir);
        case "rename": {
          const named = shell === undefined ? seen : shell;
          return named && dispatch({ type: "dialog", dialog: { kind: "rename", session: named.id } });
        }
        case "close":
          if (shell !== undefined) return shell && close(shell);
          if (ui.map) return dispatch({ type: "map", open: false });
          if (editingConfig) return void config.back();
          if (pastShown) return dispatch({ type: "leavePast" });
          if (reading) return dispatch({ type: "transcript", at: null });
          return inCode ? closeFile(code.checkout()?.active ?? null) : shown && close(shown);
        case "copy":
          return void (reading ? document.execCommand("copy") : ui.map || terminal?.copy());
        case "paste":
          return void (reading || ui.map || terminal?.paste());
        case "tab":
          return inCode && !ui.map ? code.tab(c.index) : toSession(seatOf(crew, c.index)?.id);
        case "step":
          return inCode && !ui.map ? code.step(c.step) : toSession(neighbor(members.map((s) => s.id), currentSession(ui)?.id ?? null, c.step));
        case "travel":
          return code.travel(c.step);
        case "save":
          return void (inCode ? code : config.room).saveAll();
        case "room":
          return dispatch({ type: "room" });
        case "map":
          return dispatch({ type: "map" });
        case "view":
          return c.view === "ask" ? askAbout() : c.view === "agents" ? agentsKey() : c.view === "shells" ? shellsKey() : toggleView(c.view);
        case "shell":
          toggleView("shells", true);
          return openShellHere();
        case "followSession":
          return followShells(true);
        case "checkout":
          return openCheckouts();
        case "writtenOrder":
          return switchOrder();
        case "orderSession": {
          const button = document.querySelector(`.${orderSessionClass}`)?.getBoundingClientRect();
          return button && openWriters({ x: button.left, y: button.bottom + 4 });
        }
        case "resetLayout":
          return resetLayout();
        case "settings":
          return dispatch({ type: "settings" });
        case "setup":
          return dispatch({ type: "setup", open: true });
        case "makeAgent":
          return groupProject && dispatch({ type: "dialog", dialog: { kind: "makeAgent", project: groupProject.name } });
        case "removeAgent":
          return groupOwner && dispatch({ type: "dialog", dialog: { kind: "removeAgent", agent: groupOwner.name } });
        case "restart":
          return dispatch({ type: "dialog", dialog: { kind: "restart" } });
        case "elsewhere":
          return openElsewhere();
        case "settingsFile":
          return openConfig(settingsFile);
        case "past":
          return dispatch({ type: "past" });
        case "recentPast":
          setRecentPast((on) => !on);
          return toggleView("agents", true);
        case "change":
          return code.change(c.step);
        case "edit":
          code.editReview();
          return code.focus();
        case "overview":
          return dispatch({ type: "view", view: "overview" });
        case "board":
          return dispatch({ type: "view", view: "board" });
        case "note":
          return openNote();
        case "sendCards":
          return sendCards(ui.board.picked);
        case "startCards":
          return startCards(ui.board.picked);
        case "sortCards":
          return attempt(core.sortCards());
        case "archive":
          return openArchive();
        case "everywhere":
        case "recent":
          return dispatch({ type: "dialog", dialog: { kind: c.do } });
        case "search":
          // The scrollback of the shell with the keys; the Board's filter; find in files in the code room; in the agents' room, the terminal's scrollback.
          if (shell !== undefined) return setShellSearch(shell !== null && !shellSearch);
          if (ui.map) return;
          if (pastShown) return pastFocus.current?.("filter");
          if (onBoard) return board.root.current?.querySelector<HTMLElement>(".board-filter input")?.focus();
          return inCode ? dispatch({ type: "dialog", dialog: { kind: "find" } }) : dispatch({ type: "search" });
        case "nextWaiting":
          return nextWaiting();
        case "deliver":
          return seen && heldOf(seen)?.deliverable && deliver(seen.id);
        case "noAnswer":
          return seen && questionIn(seen) && dropQuestion(seen.id);
      }
    },
    [ui, seen, shown, crew, members, close, deliver, dropQuestion, openNew, openNote, inCode, code, closeFile, toggleView, resetLayout, openConfig, editingConfig, config.back, config.room, askAbout, agentsKey, shellsKey, shownShell, shellTerminals, shellSearch, openShellHere, followShells, transcript, pastShown, switchOrder, onBoard, onSetup, openAdd, openNewAgent, openImport, openOffers, board.root, sendCards, startCards, openArchive, attempt, nextWaiting],
  );

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const key = windowKey(ev);
      if (!key) return;
      // The editor has the keys, or a terminal: the room's, or a shell over either room.
      const editor = (inCode || editingConfig) && !ui.map && !keysInShells();
      if (leaves(key, { dialog: ui.dialog?.kind ?? null, editor, file: inCode && editor, review: code.reviewing(), text: textHasKeys() })) return;
      const c = commandFor(key);
      ev.preventDefault();
      ev.stopPropagation(); // before the terminal sends it to the program
      if (!ev.repeat || c.do === "step" || c.do === "change" || c.do === "travel") run(c);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [run, ui.dialog, ui.map, inCode, editingConfig, code]);
  useEffect(() => wails.onMenu((command) => run({ do: command })), [run]);

  // Esc leaves the file that Settings edits, then Settings; a field, a menu and the editor take their own Esc first.
  useEffect(() => {
    if (!onSettings || ui.map || ui.dialog) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape" || ev.defaultPrevented) return;
      takeKey(ev); // an Esc in the terminal would stop the agent's turn
      if (editingConfig) void config.back();
      else dispatch({ type: "settings", open: false });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSettings, ui.map, ui.dialog, editingConfig, config.back]);

  // Esc outside the terminal folds the map or leaves the transcript, then goes back to the main session; a field, a view and the terminal take their own Esc first.
  const leave = useMemo(() => escapeOf(ui), [ui]);
  useEffect(() => {
    if (!leave || ui.dialog) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape" || ev.defaultPrevented || (ev.target as Element).closest?.(".terminals, input, textarea")) return;
      takeKey(ev);
      dispatch(leave);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [leave, ui.dialog]);

  // Shift pressed twice opens Search Everywhere, as in JetBrains.
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (doubleShift.down(ev, ev.timeStamp) && !ui.dialog) dispatch({ type: "dialog", dialog: { kind: "everywhere" } });
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [doubleShift, ui.dialog]);

  const all = groups(ui);
  const counts = stateCounts(sessions);
  const place = group && room ? placeIn(ui, group) : { branch: "", dir: "" };
  const active = checkout.files.find((f) => f.path === checkout.active);
  const dialog = ui.dialog;
  const aboutFinished = dialog?.kind === "finishedMenu" ? finished.find((f) => f.id === dialog.finished) : undefined;
  const about = dialog && "session" in dialog ? everySession.find((s) => s.id === dialog.session) : undefined;
  const aboutShell = about && shells.tabs.find((t) => t.shell?.id === about.id);
  const dismiss = () => dispatch({ type: "dialog", dialog: null });
  /** The checkouts that New session offers; a card goes to a session in its own Project. */
  const startOf = (d: { group: string; dir?: string; cards?: readonly string[] }) => {
    const to = all.find((g) => g.key === d.group) ?? null;
    return startPlaces(to, d.cards === undefined ? crewOf(tree, to, null).agent : undefined, ui.feed?.projects ?? [], d.dir);
  };
  const sending = dialog?.kind === "send" ? dialog.cards.flatMap((id) => cardSource.cards.filter((c) => c.id === id && beforeWork(c))) : [];
  /** The answer that the send dialog offers to an agent of the code room's checkout. */
  const answer = dialog?.kind === "sendAnswer" && askState.thread ? askState.thread.turns[dialog.turn] : undefined;
  const quote = askQuote && askAt && askQuote.dir === askAt.dir ? askQuote.quote : null;
  // A send dialog whose answer is gone (the drawer closed, a new thread came) closes.
  const answerGone = dialog?.kind === "sendAnswer" && !answer;
  useEffect(() => {
    if (answerGone) dispatch({ type: "dialog", dialog: null });
  }, [answerGone]);
  const projectNames = ui.feed?.projects.map((p) => p.name) ?? [];
  const toBoard = () => dispatch({ type: "view", view: "board", open: true });
  /** The rows of the places of every Project, in the Agents and the Projects views. */
  const placeRows: PlaceRowsProps = {
    place: past ? (past.session ? null : "past") : onBoard ? "board" : onOverview ? "overview" : null,
    forYou: forYou(cardSource.cards),
    onPlace: (to) => dispatch(to === "past" ? { type: "past" } : { type: "view", view: to, open: true }),
  };
  const now = new Date();
  /** The session on the screen, while another machine has its work, and that work while it is in the list. */
  const movedRow = shown && rowOfSession(tree, shown.id);
  const movedWork = shown && movedRow?.moved ? away.state.works.find((w) => w.id === movedRow.node.task?.id && projectWithKey(w.project) === shown.project) : undefined;
  /** The path of a file of the config folder, as the window names it. */
  const configPath = (path: string) => shortHome(`${prefs.file.slice(0, prefs.file.lastIndexOf("/"))}/${path}`);
  const settingHits = settingDefs.map((def): SettingHit => {
    const value = valueOf(def, prefs.settings);
    return { def, value: def.control === "theme" ? (theme?.name ?? "") : valueText(def, value), ...(def.control === "switch" ? { on: value === true } : {}) };
  });

  /** Opens what Search Everywhere found. */
  const choose = (row: Row) => {
    // A switch flips where it is found: the search stays, and shows its new state.
    if (row.kind === "setting" && row.setting.on !== undefined) return writeSetting(settings.set(row.setting.def.key, !row.setting.on));
    dismiss();
    switch (row.kind) {
      case "project":
        return dispatch({ type: "group", key: row.group });
      case "file":
        return projectAt && openFile({ project: projectAt.project, dir: projectAt.dir, path: row.path });
      case "symbol":
        return projectAt && openFile({ project: projectAt.project, dir: projectAt.dir, path: row.symbol.path }, { at: row.symbol.at });
      case "session":
        return dispatch({ type: "session", id: row.session });
      case "card":
        return dispatch({ type: "card", card: row.card });
      case "setting":
        return showSetting(row.setting.def.key);
      case "action":
        return run(row.command);
      case "output":
        inShells.current = false; // the transcript takes the keys
        return dispatch({ type: "transcript", at: { session: row.hit.session, turn: row.hit.turn, query: row.query } });
    }
  };

  /** The views in their slots, once the core sent the settings. */
  const slotsAt: SlotPlace | null = prefs.ready ? { layout, place: slotPlace, project: !!projectAt } : null;
  const badges = { changes: changeTotals?.files ?? 0 };
  const openViewMenu = (view: ViewId, at: { x: number; y: number }) => dispatch({ type: "dialog", dialog: { kind: "viewMenu", view, x: at.x, y: at.y } });
  /** Where a moved view opens: none in Settings, where it is moved for the other places. */
  const opensAt = onSettings ? null : slotPlace;
  const viewCommands: ViewCommands = { onToggle: (id) => toggleView(id), onMenu: openViewMenu };
  const slotDrag = useSlotDrag(
    (id, to, before) => changeLayout(moveView(layout, opensAt, id, to, before)),
    (size: Partial<Sizes>) => changeLayout(resize(layout, size)),
  );
  /** The menu of a view: the slots it moves to, its own ticked, and Reset the layout. */
  const viewMenu = (id: ViewId): MenuItem[] => {
    const here = slotOf(layout, id);
    return [
      ...slots.map(
        (slot): MenuItem => ({
          label: slotNames[slot],
          checked: slot === here,
          run: () => {
            dismiss();
            if (slot !== here) changeLayout(moveView(layout, opensAt, id, slot));
          },
        }),
      ),
      {
        label: "Reset the layout",
        ruleAbove: true,
        run: () => {
          dismiss();
          resetLayout();
        },
      },
    ];
  };

  /** The agents' writes, as Files and Changes show them. */
  const writes: Writes = { last: written?.last, ordered, order, onOrdered: switchOrder, onSessions: openWriters };

  /** What the Agents tree and the map show, and where a click on a session leads in both. */
  const ofTheTree = {
    core,
    tree: agents.tree,
    view: tree,
    error: agents.error,
    rising: rising.current,
    live: everySession,
    results: ui.feed?.results ?? noResults,
    home: params.home,
    current: shown?.id ?? null,
    offers,
    onOffer: openOffers,
    opening,
    onOpenAgent: openAgent,
    onSession: openSession,
    onFinished: openFinished,
    onProject: showProject,
    onNewAgent: openNewAgent,
    onMenu: (id: string, at: Point) => dispatch({ type: "dialog", dialog: { kind: "sessionMenu", session: id, ...at } }),
    onFinishedMenu: (id: string, at: Point) => dispatch({ type: "dialog", dialog: { kind: "finishedMenu", finished: id, ...at } }),
    onAgentMenu: (agent: string, at: Point) => dispatch({ type: "dialog", dialog: { kind: "agentMenu", agent, ...at } }),
  };

  /** A view in its slot, in a region of its own. */
  const slotView = (id: ViewId, slot: Slot): ReactNode => {
    const frame: FrameOf = {
      slot,
      onMenu: (at) => openViewMenu(id, at),
      onFold: () => {
        toggleView(id, false);
        if (id === "shells") inShells.current = false;
        if (id === "ask" || id === "shells") keysBack();
      },
    };
    switch (id) {
      case "agents":
        return (
          <Region name="Agents" onReload={reload}>
            <AgentsTool
              frame={frame}
              {...ofTheTree}
              {...placeRows}
              covered={ui.map}
              onMap={() => dispatch({ type: "map", open: true })}
              onScreen={room && !past ? ui.group : null}
              folded={folded}
              onFolded={setFolded}
              wantsKeys={treeKeys}
              onKeysTaken={treeKeysTaken}
              onLeave={keysBack}
              onTakeAway={takeAway}
              past={recentPast}
              onPast={setRecentPast}
              pastSession={past?.session ?? null}
              onPastSession={(id) => dispatch({ type: "pastSession", id })}
              onAllPast={(agent) => dispatch({ type: "past", agent })}
              renaming={renamedInTree ? renaming : null}
              onRenamed={renamed}
              onRepository={(project) => {
                dispatch({ type: "code", group: project, dir: ui.feed?.projects.find((p) => p.name === project)?.dir });
                code.focus();
              }}
              onMakeAgent={(project) => dispatch({ type: "dialog", dialog: { kind: "makeAgent", project } })}
              onNewIn={(project) => openNew(project)}
              onProjects={() => toggleView("projects", true)}
              onRefresh={() => agents.read(true)}
            />
          </Region>
        );
      case "projects":
        return (
          <Region name="Projects" onReload={reload}>
            <Rail
              frame={frame}
              groups={ui.feed ? all : null}
              {...placeRows}
              current={room ? ui.group : null}
              cards={openCounts(cardSource.cards)}
              onSelect={(key) => dispatch({ type: "group", key })}
              onMove={move}
              onAdd={() => openAdd()}
              onImport={() => openImport()}
              offers={offers}
              onOffer={openOffers}
            />
          </Region>
        );
      case "files":
        return (
          treeAt && (
            <Region name="Files" place={treeAt.dir} onReload={reload}>
              <FilesTool
                frame={frame}
                checkout={checkout}
                writes={writes}
                onOpen={(path) => {
                  dispatch({ type: "room", room: "code" });
                  void code.open(path);
                  code.focus();
                }}
                onFolder={(f) => code.folder(f)}
                onReveal={() => code.reveal()}
              />
            </Region>
          )
        );
      case "changes":
        return (
          projectAt && (
            <Region name="Changes" place={projectAt.dir} onReload={reload}>
              <ChangesTool
                frame={frame}
                changes={changes}
                agents={agentsIn(projectAt.dir, sessions)}
                writes={writes}
                reviewing={active?.review ? active.path : null}
                onReview={(path) => {
                  dispatch({ type: "room", room: "code" });
                  void code.review(path);
                  code.focus();
                }}
                onRefresh={() => events.current?.changes({ project: projectAt.project, dir: projectAt.dir })}
              />
            </Region>
          )
        );
      case "activity":
        return (
          <Region name="Activity" onReload={reload}>
            <ActivityTool
              frame={frame}
              tree={agents.tree}
              error={agents.error}
              agent={crew.agent?.name}
              project={ownProject}
              members={followed}
              live={sessions}
              home={params.home}
              onSession={(id) => dispatch({ type: "session", id })}
            />
          </Region>
        );
      case "cards":
        return (
          <Region name="Cards" onReload={reload}>
            <CardsTool
              frame={frame}
              board={board}
              project={onBoard ? ui.board.project : ((room && group?.project?.name) || "")}
              sessions={sessions}
              shown={shown?.id ?? null}
              home={params.home}
              covered={dialog !== null}
              onNew={openNote}
              onBoard={toBoard}
            />
          </Region>
        );
      case "shells":
        return (
          <Region name="Shells" onReload={reload}>
            <ShellsTool
              frame={frame}
              shells={shells}
              renaming={renamedInShells ? renaming : null}
              onRenamed={renamed}
              onMenu={(id, at) => dispatch({ type: "dialog", dialog: { kind: "sessionMenu", session: id, x: at.x, y: at.y } })}
              onClose={close}
              onLeave={keysToRoom}
              searching={shellSearch}
              onSearchClose={() => {
                setShellSearch(false);
                keysBack();
              }}
            />
          </Region>
        );
      case "ask":
        return askAt && <Region name="Ask about code" place={askAt.dir} onReload={reload}>{askView(frame, askAt)}</Region>;
    }
  };

  /** Ask about code, for the checkout of the Project on the screen. */
  const askView = (frame: FrameOf, at: ProjectPlace) => (
    <AskDrawer
      frame={frame}
      state={askState}
      quote={quote}
      where={codeWhere}
      agents={agentsOf(at.dir, sessions).length}
      kept={askKept}
      focusKey={askFocus}
      onAsk={async (question) => {
        await core.ask(at.project, at.dir, quote, question);
        setAskQuote(null);
      }}
      onStop={() => attempt(core.stopAsk(at.project, at.dir))}
      onDropQuote={() => setAskQuote(null)}
      onKeep={async (i) => {
        const thread = askState.thread;
        const turn = thread?.turns[i];
        if (!thread || !turn) return;
        const n = noteOf(thread, turn, shortDir(at.dir, params.home));
        const kept = core.addCard({ project: at.project, text: n.text, context: n.context, of: at.project });
        attempt(kept);
        await kept;
        setAskKept((s) => new Set(s).add(turnKey(thread, i)));
      }}
      onSend={(turn) => dispatch({ type: "dialog", dialog: { kind: "sendAnswer", turn } })}
      onLink={(href) => void wails.openURL(href)}
    />
  );

  /** What the main area shows: another place draws it again after a fault. */
  const mainPlace = [past ? `past ${past.session}` : "", room ? ui.group : ui.view, ui.room, shown?.id ?? "", transcript ? "transcript" : "", inCode ? (checkout.active ?? "") : (config.file?.path ?? "")].join("\n");
  /** What the island says of the place, and what more its tip has. */
  const said = placeText(ui.map ? "map" : past ? "past" : ui.view === "sessions" ? (group ?? "board") : ui.view, { agent: crew.agent?.name, session: agentsSession(ui), code: inCode ? place.branch || undefined : undefined, only: ui.board.project, working: counts.working });
  const placeTip = [
    said.switches ? [place.branch, shortHome(place.dir)].filter(Boolean).join(", ") : ui.feed ? `${plural(ui.feed.projects.length, "Project", "Projects")}, ${plural(sessions.length, "session", "sessions")}` : "",
    counts.working > 0 ? workingText(counts) : "",
  ]
    .filter(Boolean)
    .join("\n");
  /** Reloads the page once the files with edits are saved, or after a short wait. */
  const reload = () => void savedOrLate(saveBoth(code, config.room)).finally(() => location.reload());

  const openHit = (path: string, at: Spot) => {
    dismiss();
    void code.open(path, at);
  };

  const toSetup = () => {
    dismiss();
    dispatch({ type: "setup", open: true });
  };

  /** What the Operator opened in the island: it has the keys until they dismiss it. */
  const own = (action: IslandAction, face: ReactNode): Open => ({ key: dialog!.kind, action, face, modal: { onDismiss: dismiss } });
  const inIsland = (): Open | null => {
    switch (dialog?.kind) {
      case "everywhere":
        return own(
          "search",
          <SearchEverywhere
            sources={{
              groups: all,
              sessions: everySession,
              cards: [...cardSource.cards, ...(board.archive ?? [])],
              settings: settingHits,
              actions: actionsAt({ group: !!room && !!group, project: !!room && !!group?.project, code: inCode && !ui.map, session: !!seen, prompt: !!seen && !!heldOf(seen)?.deliverable, question: !!seen && !!questionIn(seen), transcript: !!transcript, ordered: showsWrites && !!order?.session, picked: onBoard ? ui.board.picked.length : 0, unsorted: !cardSource.sort.running && cardSource.cards.some((c) => c.column === "inbox" && groupOf(c, cardSource) === "new"), agent: room === "agents" && !!crew.agent && !!crew.main, file: inCode && !!checkout.active, shellKept: shells.shown.kept, offers: offers.length > 0, owner: !groupProject || !agents.tree ? undefined : groupOwner ? "agent" : "none", agents: agentsOnly(sessions).length > 0, elsewhere: away.state.works.length > 0 }),
            }}
            files={projectAt ? { project: projectAt.project, load: () => core.paths(projectAt.project, projectAt.dir) } : null}
            symbols={
              projectAt
                ? {
                    project: projectAt.project,
                    find: (query, signal) => {
                      // The servers live in the code room's editor, which starts for them in either room.
                      code.start(editorHost);
                      return code.symbols({ project: projectAt.project, dir: projectAt.dir }, query, signal);
                    },
                  }
                : null
            }
            output={{
              // In a room the sessions of its Agent; elsewhere every agent's.
              find: (query, signal) => core.output(query, (room ? members : sessions).map((s) => s.id), signal),
            }}
            now={now}
            onChoose={choose}
            onDismiss={dismiss}
          />,
        );
      case "new":
        return own(
          "session",
          <NewSession
            core={core}
            from={startOf(dialog)}
            sessions={sessions}
            preferred={dialog.dir}
            home={params.home}
            cards={dialog.cards?.length}
            firstKind={page.sessionKind}
            now={now}
            onStart={create}
            onDismiss={dismiss}
          />,
        );
      case "note":
        return own(
          "note",
          <NoteDialog
            initial={draft.current!}
            projects={projectNames}
            onChange={(d) => keepDraft({ ...draft.current!, ...d })}
            onSave={(d) => {
              const saved = { ...draft.current!, ...d };
              dismiss();
              keepDraft(noDraft);
              store(noteProjectKey, d.project);
              attempt(
                board.add(saved).catch((e: unknown) => {
                  keepDraft(saved); // nothing is lost
                  throw e;
                }),
              );
            }}
            onDismiss={dismiss}
          />,
        );
      case "switch":
        return own("project", <SwitchProject groups={all} onSelect={openProject} onAdd={openAdd} offers={offers} onOffer={openOffers} onDismiss={dismiss} />);
      case "close":
        if (!about) return null;
        return own(
          "end",
          <CloseDialog
            session={about}
            of={ownerName(about)}
            shell={aboutShell && tabName(aboutShell)}
            commands={dialog.commands}
            home={params.home}
            onClose={() => {
              dismiss();
              attempt(core.close(about.id));
            }}
            onDismiss={dismiss}
          />,
        );
      case "closeFile":
        return own(
          "end",
          <CloseFileDialog
            path={dialog.path}
            why={whyUnsaved(checkoutOf(codeState.code, dialog.dir).files.find((f) => f.path === dialog.path))}
            onClose={() => {
              dismiss();
              code.discard(dialog.path, dialog.dir);
            }}
            onDismiss={dismiss}
          />,
        );
      case "send": {
        if (sending.length === 0) return null;
        const one = sending.length === 1 ? sending[0] : undefined;
        const ids = sending.map((c) => c.id);
        return own(
          "send",
          <SendDialog
            what={theCards(sending.length)}
            paper={
              <Paper name={one ? one.title : theCards(sending.length)} projects={[...new Set(sending.map((c) => c.project))]}>
                {one ? one.goal || one.notes.map((n) => n.text).join("\n\n") : sending.map((c, i) => `${i + 1}. ${nameOf(c)}`).join("\n")}
              </Paper>
            }
            as="prompt"
            sessions={agentsFor(sending, sessions)}
            home={params.home}
            onSend={(id) => {
              dismiss();
              attempt(core.sendCards(ids, id).then(() => dispatch({ type: "session", id })));
            }}
            onNew={() => startCards(ids)}
            onDismiss={dismiss}
          />,
        );
      }
      case "sendAnswer": {
        if (!answer || !askAt || !askState.thread) return null;
        const draft = draftOf(askState.thread, answer);
        return own(
          "send",
          <SendDialog
            what="the answer"
            paper={
              <Paper name="The answer" projects={[askAt.project]}>
                {draft}
              </Paper>
            }
            as="draft"
            sessions={agentsOf(askAt.dir, sessions)}
            home={params.home}
            onSend={(id) => {
              dismiss();
              attempt(core.prompt(id, draft, false).then(() => dispatch({ type: "session", id })));
            }}
            onDismiss={dismiss}
          />,
        );
      }
      case "share":
        return { ...own("share", <ShareDialog share={dialog.share} onAnswer={board.answerShare} />), modal: { onDismiss: () => board.answerShare(false) } };
      case "elsewhere":
        if (away.state.works.length === 0) return null;
        return own(
          "work",
          <WorkList
            state={away.state}
            chosen={dialog.work}
            onChoose={(work) => dispatch({ type: "dialog", dialog: { kind: "elsewhere", work } })}
            projectOf={projectWithKey}
            sessions={sessions}
            home={params.home}
            now={now}
            onContinue={(work) => attempt(core.continueHere(work))}
            onSession={(id) => {
              dismiss();
              openSession(id);
            }}
            onDismiss={dismiss}
          />,
        );
      case "restart":
        return own("restart", <RestartDialog core={core} sessions={sessions} onDismiss={dismiss} />);
      case "recent":
        return own(
          "recent",
          <Recent
            core={core}
            sessions={sessions}
            projects={ui.feed?.projects ?? []}
            here={{ session: shown?.id, file: codeAt && checkout.active ? { dir: codeAt.dir, path: checkout.active } : undefined }}
            now={now}
            onSession={(id) => dispatch({ type: "session", id })}
            onFile={(f, review) => openFile(f, { review })}
            onDismiss={dismiss}
          />,
        );
      case "find":
        if (!codeAt) return null;
        return own(
          "find",
          <FindInFiles core={core} room={code} place={{ project: codeAt.project, dir: codeAt.dir, where: codeWhere }} last={lastFind.current} onKeep={keepFind} onOpen={openHit} onDismiss={dismiss} />,
        );
      case "usages": {
        const { usages } = codeState;
        if (!codeAt || usages?.dir !== codeAt.dir) return null;
        return own("find", <UsagesDialog key={usages.id} usages={usages} core={core} room={code} project={codeAt.project} where={codeWhere} onOpen={openHit} onDismiss={dismiss} />);
      }
      case "deleteCard": {
        const card = board.find(dialog.card);
        return card ? own("end", <DeleteCard card={card} onDelete={() => board.remove(card)} onDismiss={dismiss} />) : null;
      }
      case "removeAgent":
        return own(
          "end",
          <RemoveAgent
            core={core}
            agent={dialog.agent}
            project={agents.tree?.agents.find((a) => a.name === dialog.agent)?.repositories.find((r) => r.project)?.project}
            onRemoved={(change) => {
              dismiss();
              agentChanged(change, true);
            }}
            onDismiss={dismiss}
          />,
        );
      case "addProject":
        return own(
          "add",
          <AddProject
            core={core}
            home={params.home}
            first={dialog.first}
            now={now}
            onOpen={(key) => dispatch({ type: "group", key })}
            onAdded={(name) => {
              dismiss();
              if (!onSetup) setAdded(name);
            }}
            onAgent={agentCame}
            onDismiss={dismiss}
          />,
        );
      case "importProjects":
        return own("add", <ImportProjects core={core} home={params.home} first={dialog.first} onAdded={(names) => bringing.current.added(names)} onAgent={agentCame} onDismiss={dismiss} />);
      case "offers":
        return own("add", <OffersDialog core={core} home={params.home} offers={offers} first={dialog.key} onDismiss={dismiss} />);
      case "makeAgent":
        return own(
          "agent",
          <MakeAgent
            core={core}
            project={dialog.project}
            home={params.home}
            onMade={(change) => {
              dismiss();
              agentCame(change);
            }}
            onSetup={toSetup}
            onDismiss={dismiss}
          />,
        );
      case "newAgent":
        return own(
          "agent",
          <NewAgent
            core={core}
            home={params.home}
            first={dialog.first}
            now={now}
            size={() => pool.current!.measure()}
            onAgent={agentCame}
            onMade={(session) => {
              dismiss();
              setMade(session.id);
            }}
            onSetup={toSetup}
            onDismiss={dismiss}
          />,
        );
    }
    return null;
  };
  const asking = news.ask && sessions.find((s) => s.id === news.ask!.session);
  const askOpen = (s: Session): Open => ({
    key: `ask ${askKey(news.ask!)}`,
    action: "question",
    face: <AskFace session={s} of={ownerName(s)} home={params.home} more={news.more} onGo={() => openSession(s.id)} onLater={news.leave} />,
    leaves: { after: askStays, onLeave: news.leave },
  });
  const wordOf = (click: WorkClick): Open => ({
    key: `click ${clickKey(click)}`,
    action: click.came ? "done" : "question",
    face: (
      <ClickFace
        click={click}
        here={away.state.machine ?? "this machine"}
        home={params.home}
        onOpen={() => {
          away.leave();
          openElsewhere(click.work);
        }}
      />
    ),
    leaves: { after: click.came ? endStays : askStays, onLeave: away.leave },
  });
  /** What is open in the island: the Operator's own, else a question, else a word that work is done or came here. */
  const open: Open | null =
    inIsland() ??
    (asking
      ? askOpen(asking)
      : news.word
        ? { key: `done ${news.word.id}`, action: "done", face: <DoneFace session={news.word} />, leaves: { after: wordStays, onLeave: news.leave } }
        : !dialog && away.word ? wordOf(away.word) : null);

  return (
    <ProjectMarks.Provider value={projectMarks}>
      <div className={["window", onBoard && "on-board", ui.map && "on-map"].filter(Boolean).join(" ")} {...slotDrag.handlers}>
        <Glass frame={frame} />
        <Region name="The strip" line frame={(view) => <header className="window-strip">{view}</header>}>
          <Strip
            frame={frame}
            actions={wails}
            island={
              <Island
                {...said}
                tip={placeTip}
                onSwitch={said.switches ? () => dispatch({ type: "dialog", dialog: { kind: "switch" } }) : undefined}
                rooms={
                  room && group?.project && !past && !ui.map
                    ? { room: ui.room, waiting: stateCounts(members).waiting, changed: changeTotals?.files ?? 0, onRoom: (room) => dispatch({ type: "room", room }) }
                    : null
                }
                waiting={counts.waiting}
                onNextWaiting={nextWaiting}
                lost={!connected}
                pill={pill}
              />
            }
          >
            <ViewKeys of={["rightTop", "rightBottom"]} at={slotsAt} badges={badges} commands={viewCommands} drag={slotDrag} covered={ui.map} />
            <i className="gap" />
            <GlassKey title="Search Everywhere" keys="Shift Shift" icon={<Search />} onClick={() => dispatch({ type: "dialog", dialog: { kind: "everywhere" } })} />
            <GlassKey title="Write a note" keys={keyOf("note")} icon={<NotebookPen />} onClick={openNote} />
            {room && group && !past && <GlassKey title="New session" keys={keyOf("new")} icon={<Plus />} onClick={() => run({ do: "new" })} />}
            <GlassKey title="Settings" keys={keyOf("settings")} icon={<SettingsIcon />} pressed={onSettings} onClick={() => dispatch({ type: "settings" })} />
          </Strip>
        </Region>
        <Side
          side="left"
          at={slotsAt}
          view={slotView}
          covered={ui.map}
          foot={
            <Dock
              limits={ui.feed?.limits}
              notices={ui.feed?.notices}
              onNoticeSettings={(url) => attempt(wails.openSettings(url))}
              restarts={restartsDue(sessions).length}
              onRestarts={() => dispatch({ type: "dialog", dialog: { kind: "restart" } })}
            >
              <ViewKeys of={["leftTop", "leftBottom", "bottom"]} at={slotsAt} badges={badges} commands={viewCommands} drag={slotDrag} />
            </Dock>
          }
        />
        <div {...under(ui.map)} className="well">
          <main className={onPage ? "main-area page" : "main-area"}>
            <Region name="The main area" place={mainPlace} onAgain={keysBack} onReload={reload}>
              {!connected && <CoreLost retryAt={retryAt} why={unreachable} onTryNow={() => events.current?.retryNow()} />}
              {ui.feed?.error && <p className="banner">The Projects cannot be read: {ui.feed.error}</p>}
            {prefs.fault && (
              <p className="banner settings-fault" role="alert">
                The settings file has a fault, so the window keeps the last good settings and saves no change until it is fixed. {prefs.fault}
                {config.file?.path !== settingsFile && (
                  <button className="btn sm" type="button" onClick={() => openConfig(settingsFile)}>
                    Open the file
                  </button>
                )}
              </p>
            )}
              {error && (
                <p className="banner" title="Click to dismiss" onMouseDown={keepFocus} onClick={() => setError("")}>
                  {error}
                </p>
              )}
              {past?.session && (
                <PastSessionPage key={past.session} core={core} id={past.session} live={sessions.map((s) => s.id).join()} onBringBack={() => bringBack(past.session!)} onSession={openSession} focus={pastFocus} home={params.home} listed={past.listed} onBack={() => dispatch({ type: "leavePast" })} />
              )}
              {past?.listed && (
                <PastPage
                  core={core}
                  at={past}
                  focus={pastFocus}
                  live={sessions.map((s) => s.id).join()}
                  onNarrow={(to) => dispatch({ type: "narrowPast", to })}
                  onOpen={(id) => dispatch({ type: "pastSession", id })}
                  onLeave={() => dispatch({ type: "leavePast" })}
                />
              )}
              {onOverview && (
                <OverviewPage
                  core={core}
                  groups={ui.feed ? all : null}
                  tree={agents.tree}
                  current={ui.group}
                  last={lastOverview}
                  unfolded={unfolded}
                  onUnfolded={setUnfolded}
                  onShow={(id) => dispatch({ type: "session", id })}
                  onOpen={(key) => dispatch({ type: "group", key })}
                  onStart={openNew}
                  onReadAgain={readTree}
                />
              )}
              {onBoard && ui.feed && <BoardPage board={board} sessions={sessions} home={params.home} covered={dialog !== null} onNew={openNote} onProjects={(projects, at) => dispatch({ type: "dialog", dialog: { kind: "boardProjects", projects, ...at } })} onProblems={(at) => dispatch({ type: "dialog", dialog: { kind: "cardProblems", ...at } })} />}
              {onSetup && (
                <SetupPage
                  state={setup.state}
                  error={setup.error}
                  looking={setup.looking}
                  projects={projectNames}
                  offers={offers}
                  focus={setupFocus}
                  onImport={() => openImport(staysHere)}
                  onAdd={() => openAdd()}
                  onOffers={() => openOffers()}
                  onStart={(name) => openNew(name ?? folders)}
                  onOpenAgent={openAgent}
                  onShell={() => run({ do: "shell" })}
                  onCopy={wails.copy}
                  onLink={(url) => attempt(wails.openURL(url))}
                  onLook={setup.look}
                  onSkip={(step, skipped) => attempt(setup.skip(step, skipped))}
                  onMakeAgent={(project) => dispatch({ type: "dialog", dialog: { kind: "makeAgent", project } })}
                  onRemoveAgent={(agent) => dispatch({ type: "dialog", dialog: { kind: "removeAgent", agent } })}
                  planModule={(name, on) => core.switchPlan(name, on)}
                  switchModule={(name, on) => core.switchModule(name, on).finally(setup.again)}
                  installKalfa={(shown) => core.installKalfa(shown).then(() => {}).finally(setup.again)}
                  onEnd={(how) => attempt(core.endSetup(how).then(() => dispatch({ type: "setup", open: false })))}
                />
              )}
              {onSettings && config.file && (
                <SettingsFile
                  file={config.file}
                  path={configPath(config.file.path)}
                  editor={config.editor}
                  host={config.host}
                  onBack={() => void config.back()}
                  onTakeDisk={() => void config.room.takeDisk(config.file!.path)}
                  onKeepMine={() => void config.room.keepMine(config.file!.path)}
                  onDiscard={() => config.room.discard(config.file!.path)}
                  foot={<CodeFoot code={config.room} onCopy={(text) => void wails.copy(text)} />}
                />
              )}
              {onSettings && !config.file && prefs.ready && (
                <SettingsPlace
                  defs={settingDefs}
                  settings={prefs.settings}
                  file={shortHome(prefs.file)}
                  themes={themes}
                  theme={theme}
                  layout={layout}
                  at={ui.setting}
                  onSet={(key, value) => writeSetting(settings.set(key, value))}
                  onDefault={(key) => writeSetting(settings.remove(key))}
                  onViewMenu={openViewMenu}
                  onResetLayout={resetLayout}
                  onMakeTheme={makeTheme}
                  onOpen={openConfig}
                />
              )}
              {shown && (
                <RoomBar
                  crew={crew}
                  session={shown}
                  results={ui.feed?.results ?? noResults}
                  home={params.home}
                  renaming={renaming === shown.id && !renamedInTree}
                  onRenamed={(name) => renamed(shown.id, name)}
                  onMain={() => toSession(mainId)}
                  onDeliver={() => deliver(shown.id)}
                  onNoAnswer={() => dropQuestion(shown.id)}
                  changes={changeTotals}
                  onReview={reviewAll}
                />
              )}
              {shown && transcript && <Transcript core={core} session={shown} at={transcript} list={transcriptList} onBack={() => dispatch({ type: "transcript", at: null })} />}
              <Kept className={shown && isEnded(shown) ? "stage ended" : "stage"} element={terminals} style={{ display: room === "agents" && !transcript && !past ? undefined : "none" }}>
                {ui.feed && room === "agents" && !past && !shown && group && <EmptyRoom group={group} hasProjects={ui.feed.projects.length > 0} offers={offers} onNew={() => openNew(group.key)} onImport={() => openImport()} onAdd={() => openAdd()} onOffer={openOffers} />}
                {shown && attach[shown.id] === "lost" && <p className="lost-note">The connection to this session is lost; attaching again…</p>}
              </Kept>
              {shown && movedRow?.moved && room === "agents" && !transcript && !past && (
                <MovedStrip session={shown} moved={movedRow.moved} closed={movedRow.node.task?.status === "closed"} now={now} onContinue={movedWork && (() => openElsewhere(movedWork))} onClose={() => close(shown)} />
              )}
              {shown && isEnded(shown) && !movedRow?.moved && room === "agents" && !transcript && !past && <EndedStrip session={shown} taskOpen={hasOpenTask(tree, shown.id)} onBack={() => attempt(bringBack(shown.id))} onClose={() => close(shown)} />}
              <section className="code-room" aria-label="The code room" style={{ display: inCode ? undefined : "none" }}>
                <CodeView
                  checkout={checkout}
                  editor={codeState}
                  picker={codeAt && group?.project && <CheckoutButton name={checkoutName(group.project, codeAt.dir, codeAt.branch)} dir={shortHome(codeAt.dir)} open={dialog?.kind === "checkout"} onOpen={openCheckouts} />}
                  changes={changes}
                  room={code}
                  host={editorHost}
                  onSelect={(path) => code.select(path)}
                  onClose={closeFile}
                  onFolder={(f) => {
                    toggleView("files", true);
                    code.reveal(f);
                    code.folder(f, true);
                  }}
                  onTakeDisk={(path) => void code.takeDisk(path)}
                  onKeepMine={(path) => void code.keepMine(path)}
                  onDiscard={(path) => code.discard(path)}
                  onStep={(step) => code.change(step)}
                  onEdit={() => {
                    code.editReview();
                    code.focus();
                  }}
                  onKeep={(path) => code.keep(path)}
                  onCopy={(text) => void wails.copy(text)}
                />
              </section>
              {ui.search && shown && pool.current?.shown() && (
                <SearchBar key={shown.id} terminal={pool.current.shown()!} onClose={() => dispatch({ type: "search", open: false })} />
              )}
            </Region>
          </main>
          <BottomPanel at={slotsAt} view={slotView} />
        </div>
        {onBoard && <PickBar board={board} />}
        <Side side="right" at={slotsAt} view={slotView} covered={ui.map} />
        <Region name="The map" place={String(ui.map)} frame={(view) => ui.map && <section className="map on-glass open">{view}</section>} onAgain={keysBack} onReload={reload}>
          <MapView {...ofTheTree} open={ui.map} onFold={foldMap} asking={mapAsks.current} focus={mapFocus} />
        </Region>
      </div>
      <Region
        name="The card"
        place={ui.board.open ?? dialog?.kind}
        frame={(view) => (
          <Overlay
            label="The card cannot be shown"
            onDismiss={() => {
              board.change({ do: "card", card: null });
              dismiss();
            }}
          >
            {view}
          </Overlay>
        )}
        onReload={reload}
      >
        <BoardLayer board={board} sessions={sessions} home={params.home} projects={projectNames} dialog={dialog} onDismiss={dismiss} onLeave={keysBack} />
      </Region>
      <Region
        name="The island"
        place={open?.key}
        frame={(view) => (
          <Overlay label="The island cannot open" onDismiss={dismiss}>
            {view}
          </Overlay>
        )}
        onReload={reload}
      >
        <OpenIsland pill={pill} lights={lights} open={open} />
      </Region>
      <Region
        name="The menu"
        place={dialog?.kind}
        frame={(view) => (
          <Overlay label="The menu cannot be shown" onDismiss={dismiss}>
            {view}
          </Overlay>
        )}
        onReload={reload}
      >
        {dialog?.kind === "agentMenu" && (
          <Menu
            label={`The Agent ${dialog.agent}`}
            at={{ x: dialog.x, y: dialog.y }}
            items={agentMenu(dialog.agent).map(({ command, ...entry }): MenuItem => ({
              ...entry,
              run: () => {
                dismiss();
                if (command === "open") openAgent(dialog.agent);
                else dispatch({ type: "dialog", dialog: { kind: "removeAgent", agent: dialog.agent } });
              },
            }))}
            onDismiss={dismiss}
          />
        )}
        {dialog?.kind === "checkout" && codeAt && group?.project && (
          <CheckoutPicker
            at={{ x: dialog.x, y: dialog.y }}
            of={crew.agent?.name ?? codeAt.project}
            rows={checkoutsOf(group.project, crew.agent, ui.feed?.projects ?? noProjects, sessions)}
            shown={codeAt.dir}
            onPick={(row) => {
              inShells.current = false; // the editor takes the keys
              dispatch({ type: "code", group: row.project, dir: row.dir, pick: true });
            }}
            onDismiss={dismiss}
          />
        )}
        {dialog?.kind === "viewMenu" && (
          <Menu label={`Move ${viewOf(dialog.view).title}`} caption={`Move ${viewOf(dialog.view).title} to`} at={{ x: dialog.x, y: dialog.y }} items={viewMenu(dialog.view)} onDismiss={dismiss} />
        )}
        {dialog?.kind === "writers" && order && (
          <Menu
            label="The session whose writes are numbered"
            at={{ x: dialog.x, y: dialog.y }}
            items={writersIn(written, sessions).map(
              (s): MenuItem => ({
                label: writerLabel(s, written),
                checked: s.id === order.session?.id,
                run: () => {
                  dismiss();
                  setOrderPick(s.id);
                },
              }),
            )}
            onDismiss={dismiss}
          />
        )}
        {dialog?.kind === "sessionMenu" && about && (
          <Menu
            label={`The session ${tabTitle(about)}`}
            at={{ x: dialog.x, y: dialog.y }}
            items={sessionMenu(about).map(({ command, ...entry }): MenuItem => ({ ...entry, run: () => sessionCommand(about, command) }))}
            onDismiss={dismiss}
          />
        )}
        {dialog?.kind === "finishedMenu" && aboutFinished && (
          <Menu
            label={`The finished session ${tabTitle(aboutFinished)}`}
            at={{ x: dialog.x, y: dialog.y }}
            items={finishedMenu(aboutFinished).map(({ command, ...entry }): MenuItem => ({
              ...entry,
              run: () => {
                dismiss();
                if (command === "open") openFinished(aboutFinished);
                else takeAway(aboutFinished.id);
              },
            }))}
            onDismiss={dismiss}
          />
        )}
      </Region>
    </ProjectMarks.Provider>
  );
}

/** How long a question and a word stay in the island when nobody touches them, in ms. */
const askStays = 8000;
const wordStays = 3400;
/** What came of a click has more to read. */
const endStays = 6000;

/** Whose session it is, for a name that does not say so: its Agent's, else its Project's. */
const ownerName = (s: Session) => s.kalfaAgent ?? s.project;

/** The setup stays on the screen when what it opened brought Projects in. */
const staysHere: BringingDone = () => {};

/** How long the window waits for the saves before it reloads. */
const saveLimit = 2000;

/** The saves of every file with edits, the checkouts' and the config folder's. */
async function saveBoth(code: CodeRoom, config: CodeRoom): Promise<void> {
  await Promise.all([code.saveEvery(), config.saveEvery()]);
}

/** The end of the saves, or the save limit, whichever comes first. */
function savedOrLate(saves: Promise<void>): Promise<void> {
  return Promise.race([saves, new Promise<void>((done) => setTimeout(done, saveLimit))]);
}

/** Why a file's edits cannot be saved now. */
function whyUnsaved(f: OpenFile | undefined): string {
  if (f?.conflict === "removed") return "the file was removed on disk.";
  if (f?.conflict === "changed") return "the file changed on disk.";
  return f?.error ? `${f.error}.` : "the save did not go through.";
}

/** How the window names a checkout: the Project, with its branch when it has one. */
function whereOf(p: ProjectPlace): string {
  return p.branch ? `${p.project} (${p.branch})` : p.project;
}

/** A folder with the home folder as "~". */
function shortHome(dir: string): string {
  return shortDir(dir, params.home);
}

/** The core does not answer: when the window tries again, and a button to try now. */
function CoreLost({ retryAt, why, onTryNow }: { retryAt: number | null; why: string; onTryNow(): void }) {
  const now = useNow(1000);
  const lost = why ? `booster cannot find or start the core: ${why}.` : "The core does not answer.";
  const next =
    retryAt === null
      ? "booster tries to reach it now."
      : `booster tries again in ${Math.max(0, Math.ceil((retryAt - now.getTime()) / 1000))} s and starts it when none runs; your sessions come back.`;
  return (
    <div className="banner" role="alert">
      <CircleExclamationPoint />
      <span>
        {lost} {next}
      </span>
      <button className="btn" type="button" disabled={retryAt === null} onMouseDown={keepFocus} onClick={onTryNow}>
        Try now
      </button>
    </div>
  );
}

/** A button of the strip that leads to a place of the window. */
function GlassKey({ title, keys, icon, pressed, onClick }: { title: string; keys: string; icon: ReactNode; pressed?: boolean; onClick(): void }) {
  return (
    <button className="glass-key" type="button" title={titled(title, keys)} aria-pressed={pressed} onClick={onClick}>
      {icon}
      <span className="visually-hidden">{title}</span>
    </button>
  );
}
