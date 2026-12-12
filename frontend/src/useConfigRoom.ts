/** The files that Settings edits, as the window uses them: the code room of the config folder and its file on the screen. */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { checkoutOf, type OpenFile } from "./code";
import { CodeRoom, configEditor, type CodeSnapshot } from "./codeRoom";
import { configFiles, configPlace, makeSettingsFile, settingsFile } from "./configFiles";
import type { Core, ThemesState } from "./core";
import { keptElement } from "./Kept";

export interface ConfigRoom {
  room: CodeRoom;
  /** Where its editor lives. */
  host: HTMLElement;
  editor: CodeSnapshot;
  /** The file on the screen; null while Settings shows its list, or is not on the screen. */
  file: OpenFile | null;
  /** Shows a file of the config folder in Settings, alone; an empty settings file is made when there is none. */
  open(path: string): Promise<void>;
  /** Goes back to the list, once the edits are saved; a file whose edits cannot be saved stays, and says why. */
  back(): Promise<void>;
}

export function useConfigRoom(core: Core, shown: boolean, themes: ThemesState | null): ConfigRoom {
  const [host] = useState(() => keptElement("monaco"));
  const ids = useRef<string[]>([]);
  ids.current = themes?.themes.map((t) => t.id) ?? [];
  const [room] = useState(() => new CodeRoom(configFiles(core), configEditor(() => ids.current)));
  const editor = useSyncExternalStore(room.subscribe, room.snapshot);

  // It saves as Settings leaves the screen, and reads the disk again as Settings comes back.
  useLayoutEffect(() => room.show(shown ? configPlace : null), [room, shown]);
  useEffect(() => () => room.dispose(), [room]);

  const { files, active } = checkoutOf(editor.code, configPlace.dir);
  const file = (shown && files.find((f) => f.path === active)) || null;
  const editing = file !== null;
  useEffect(() => {
    if (editing) room.start(host);
  }, [room, host, editing]);

  const close = useCallback(
    async (but?: string) => {
      room.show(configPlace); // at once: the room works only on the place it shows
      await Promise.all((room.checkout()?.files ?? []).filter((f) => f.path !== but).map((f) => room.close(f.path)));
    },
    [room],
  );
  const open = useCallback(
    async (path: string) => {
      if (path === settingsFile) await makeSettingsFile(core);
      await close(path);
      await room.open(path);
      room.focus();
    },
    [core, room, close],
  );
  const back = useCallback(() => close(), [close]);
  return { room, host, editor, file, open, back };
}
