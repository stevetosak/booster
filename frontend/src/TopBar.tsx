import { Bot, ChartGantt, ChevronDown, CodeXml, GitBranch, Hand, History, ListChecks, NotebookPen, Plus, Search, Settings, SquareKanban } from "lucide-react";
import { keepFocus } from "./input";
import { keyOf } from "./keys";
import type { Group } from "./model";
import type { Room, View } from "./ui";

/** The Project's rooms, how many of its agents wait, and how many files its checkout changed. */
export interface Rooms {
  room: Room;
  waiting: number;
  changed: number;
  onRoom(room: Room): void;
}

interface Props {
  /** The group on the screen, or the place that is of no group. */
  place: Group | Exclude<View, "sessions"> | "past";
  branch: string;
  /** The one Project that the Board shows; "" for every one. */
  only: string;
  /** How many agents wait for the Operator, in every Project. */
  waiting: number;
  /** The room switch; none on the Board, on the Overview, in Settings and in Folders. */
  rooms: Rooms | null;
  onSwitch(): void;
  /** Opens New session. */
  onNew(): void;
  onSearch(): void;
  onNote(): void;
  onNextWaiting(): void;
  /** Opens Settings, or goes back from it. */
  onSettings(): void;
}

/**
 * The top bar: where the window is (the Board, the Overview, Settings, or a Project with its
 * branch), the Project's two rooms, and on the right New session, Search
 * Everywhere, a new note, the waiting agents and Settings.
 */
export function TopBar({ place, branch, only, waiting, rooms, onSwitch, onNew, onSearch, onNote, onNextWaiting, onSettings }: Props) {
  const group = typeof place === "string" ? null : place;
  return (
    <header className="topbar" onMouseDown={keepFocus}>
      <div className="left">
        {group ? (
          <>
            <button className="widget" type="button" title={`Switch Project (${keyOf("switch")})`} onClick={onSwitch}>
              <strong>{group.name}</strong>
              <ChevronDown className="chev" />
            </button>
            {branch && (
              <span className="widget" title="The branch of the checkout on the screen">
                <GitBranch />
                <span className="label">{branch}</span>
              </span>
            )}
          </>
        ) : place === "settings" || place === "past" || place === "setup" ? (
          <span className="place-title">
            {place === "past" ? <History /> : place === "setup" ? <ListChecks /> : <Settings />}
            <strong>{place === "past" ? "Past sessions" : place === "setup" ? "Setup" : "Settings"}</strong>
          </span>
        ) : (
          <span className="place-title">
            {place === "board" ? <SquareKanban /> : <ChartGantt />}
            <strong>{place === "board" ? "Board" : "Overview"}</strong>
            <span className="label">{only || "every Project"}</span>
          </span>
        )}
      </div>
      {rooms && <RoomSwitch {...rooms} />}
      <div className="right">
        {group && (
          <button className="tool-btn" type="button" title={`New session (${keyOf("new")})`} onClick={onNew}>
            <Plus />
            <span className="label">New session</span>
          </button>
        )}
        <button className="tool-btn" type="button" title="Search Everywhere (Shift Shift)" onClick={onSearch}>
          <Search />
          <span className="label">Search</span>
          <kbd>Shift Shift</kbd>
        </button>
        <button className="tool-btn" type="button" title={`Write a note (${keyOf("note")})`} onClick={onNote}>
          <NotebookPen />
          <span className="label">Note</span>
        </button>
        {waiting > 0 && (
          <button className="tool-btn waiting" type="button" title="Go to the next agent that waits" onClick={onNextWaiting}>
            <Hand />
            <span className="label">{waiting} waiting</span>
            <kbd>{keyOf("nextWaiting")}</kbd>
          </button>
        )}
        <button className="icon-btn" type="button" aria-pressed={place === "settings"} title={`Settings (${keyOf("settings")})`} onClick={onSettings}>
          <Settings />
          <span className="visually-hidden">Settings</span>
        </button>
      </div>
    </header>
  );
}

/** The agents' room and the code room, one key apart; the side not shown carries what its room holds. */
function RoomSwitch({ room, waiting, changed, onRoom }: Rooms) {
  return (
    <div className="rooms">
      <div className="track" role="group" aria-label="Room">
        <button className="room" type="button" aria-pressed={room === "agents"} title={`The agents' room (${keyOf("room")})`} onClick={() => onRoom("agents")}>
          <Bot />
          <span className="label">Agents</span>
          {room !== "agents" && waiting > 0 && (
            <span className="held waiting" title={waiting === 1 ? "1 agent waits for you" : `${waiting} agents wait for you`}>
              {waiting}
            </span>
          )}
        </button>
        <button className="room" type="button" aria-pressed={room === "code"} title={`The code room (${keyOf("room")})`} onClick={() => onRoom("code")}>
          <CodeXml />
          <span className="label">Code</span>
          {room !== "code" && changed > 0 && (
            <span className="held changes" title={changed === 1 ? "1 file changed in this checkout" : `${changed} files changed in this checkout`}>
              {changed}
            </span>
          )}
        </button>
      </div>
      <kbd>{keyOf("room")}</kbd>
    </div>
  );
}
