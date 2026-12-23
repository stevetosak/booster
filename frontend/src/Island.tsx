import { CodeXml, Terminal, Unplug } from "lucide-react";
import type { RefObject } from "react";
import { keyOf } from "./keys";
import { StateMark } from "./StateMark";
import type { Room } from "./ui";

/** The Project's rooms, how many of its agents wait, and how many files its checkout changed. */
export interface Rooms {
  room: Room;
  waiting: number;
  changed: number;
  onRoom(room: Room): void;
}

interface Props {
  /** Where the window is: an Agent, a Project, or a place such as the Board. */
  name: string;
  /** What shows there: the session's name, or what the place holds. */
  what: string;
  /** The state of the session on the screen; none for a place without one. */
  state?: string;
  /** What more there is to know of the place: its branch, its folder, how many agents work. */
  tip: string;
  /** Opens Switch Project; none in a place that is no Project's. */
  onSwitch?(): void;
  /** The way between the agent and the code; none where there is no code. */
  rooms: Rooms | null;
  /** How many agents wait for the Operator, in every Project. */
  waiting: number;
  onNextWaiting(): void;
  /** The core does not answer. */
  lost: boolean;
  /** The pill, which the open island grows from. */
  pill?: RefObject<HTMLDivElement>;
}

/**
 * The island at rest: the black pill at the top of the window. It names the place and
 * the session on the screen and leads between the agent and its code. The amber
 * bead beside it counts the agents that wait, and a click goes to the next one.
 * What opens in the island lies over it (OpenIsland.tsx).
 */
export function Island({ name, what, state, tip, onSwitch, rooms, waiting, onNextWaiting, lost, pill }: Props) {
  const says = (
    <>
      {lost ? <Unplug className="lost" /> : state && <StateMark state={state} />}
      <strong>{lost ? "Core lost" : name}</strong>
      {(lost ? name : what) && <span className="what">{lost ? name : what}</span>}
    </>
  );
  return (
    <div className="island-place">
      <div ref={pill} className="island" role="group" aria-label="Where the window is">
        {onSwitch ? (
          <button className="who" type="button" title={[`Switch Project (${keyOf("switch")})`, tip].filter(Boolean).join("\n")} onClick={onSwitch}>
            {says}
          </button>
        ) : (
          <span className="who" title={tip || undefined}>
            {says}
          </span>
        )}
        {rooms && <RoomSwitch {...rooms} />}
      </div>
      {waiting > 0 && (
        <button className="bead" type="button" title={`${waiting === 1 ? "1 agent waits" : `${waiting} agents wait`} for you: go to the next one (${keyOf("nextWaiting")})`} onClick={onNextWaiting}>
          {waiting}
        </button>
      )}
    </div>
  );
}

/** The agents' room and the code room, one key apart; the tip of each says what it holds. */
function RoomSwitch({ room, waiting, changed, onRoom }: Rooms) {
  const agents = waiting === 0 ? "" : waiting === 1 ? ": 1 waits for you" : `: ${waiting} wait for you`;
  const code = changed === 0 ? "" : changed === 1 ? ": 1 file changed" : `: ${changed} files changed`;
  return (
    <div className="room-switch" role="group" aria-label="Room" data-room={room}>
      <button type="button" aria-pressed={room === "agents"} title={`The agents${agents} (${keyOf("room")})`} onClick={() => onRoom("agents")}>
        <Terminal />
        <span className="visually-hidden">Agents</span>
      </button>
      <button type="button" aria-pressed={room === "code"} title={`The code${code} (${keyOf("room")})`} onClick={() => onRoom("code")}>
        <CodeXml />
        <span className="visually-hidden">Code</span>
      </button>
    </div>
  );
}
