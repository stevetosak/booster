import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CodeRoom, Preview } from "./codeRoom";
import type { Hit } from "./core";
import { shownLine } from "./find";
import { keepFocus } from "./input";
import { Marked, useSelectedInView } from "./popup";

interface ListProps {
  hits: readonly Hit[];
  selected: number;
  onSelect(i: number): void;
  onOpen(i: number): void;
  /** What the list says besides its hits: none found, an error, a hint. */
  children?: ReactNode;
}

/** The lines of a search's hits, as find in files lists them: the line with its matches marked, then its file and line. */
export function HitList({ hits, selected, onSelect, onOpen, children }: ListProps) {
  const list = useRef<HTMLDivElement>(null);
  useSelectedInView(list, selected);
  return (
    <div className="results hits" ref={list} onMouseDown={keepFocus}>
      {hits.map((h, i) => {
        const line = shownLine(h);
        return (
          <button key={`${h.path}:${h.line}`} type="button" tabIndex={-1} className="row hit" aria-current={i === selected} title={`${h.path}:${h.line}`} onClick={() => onSelect(i)} onDoubleClick={() => onOpen(i)}>
            <span className="text">
              <Marked text={line.text} marks={line.marks} />
            </span>
            <span className="where">
              {h.path.slice(h.path.lastIndexOf("/") + 1)}:{h.line}
            </span>
          </button>
        );
      })}
      {children}
    </div>
  );
}

interface PreviewProps {
  room: Pick<CodeRoom, "preview">;
  /** The checkout of the hits. */
  dir: string;
  hit: Hit | undefined;
  /** A hit's file, by its path in the checkout or, outside it, its absolute path. */
  read(path: string): Promise<string>;
}

/** The selected hit's file in a read-only editor, at its line with its matches marked; each file is read once. */
export function HitPreview({ room, dir, hit, read }: PreviewProps) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const texts = useRef(new Map<string, Promise<string>>());
  const reader = useRef(read);
  reader.current = read;

  useEffect(() => {
    let alive = true;
    let made: Preview | null = null;
    room.preview(host.current!).then(
      (p) => {
        made = p;
        if (alive) setPreview(p);
        else p.dispose();
      },
      () => {}, // no editor: the list still works
    );
    return () => {
      alive = false;
      made?.dispose();
    };
  }, [room]);

  useEffect(() => {
    if (!preview) return;
    if (!hit) return preview.clear();
    let alive = true;
    let text = texts.current.get(hit.path);
    if (!text) {
      text = reader.current(hit.path);
      texts.current.set(hit.path, text);
      text.catch(() => texts.current.delete(hit.path));
    }
    text.then(
      (t) => alive && preview.show(dir, hit.path, t, hit.line, hit.columns),
      () => alive && preview.clear(),
    );
    return () => {
      alive = false;
    };
  }, [preview, dir, hit]);

  return (
    <>
      <div className="preview-title">{hit ? `${hit.path}:${hit.line}` : "\u00a0"}</div>
      <div className="preview" ref={host} />
    </>
  );
}
