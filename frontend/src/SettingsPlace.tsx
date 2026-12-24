import { ChevronDown, FileJson, Palette, Pencil, Search, TriangleAlert } from "lucide-react";
import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { settingsFile, themePath } from "./configFiles";
import type { Theme, ThemesState } from "./core";
import { slotOf, type Layout } from "./layout";
import type { Point } from "./popup";
import { groupOnScreen, groupsOf, isSet, matches, parseNumber, parseText, stepNumber, valueOf, valueText, type SettingDef } from "./settingDefs";
import { viewIcons } from "./Slots";
import { slotNames, views, type ViewId } from "./views";
import { turned } from "./theme/oklch";
import { usePlate } from "./usePlate";

interface Props {
  defs: readonly SettingDef[];
  /** The settings in use, without the defaults. */
  settings: Readonly<Record<string, unknown>>;
  /** The settings file, as the window names it. */
  file: string;
  /** None before the core sent them. */
  themes: ThemesState | null;
  /** The theme on the screen. */
  theme: Theme | null;
  layout: Layout;
  /** The setting to show first; a new object shows it again. */
  at: { key: string } | null;
  onSet(key: string, value: unknown): void;
  /** Takes a setting out of the file, so that its default holds. */
  onDefault(key: string): void;
  /** Opens the menu that moves a view, at a point. */
  onViewMenu(view: ViewId, at: Point): void;
  onResetLayout(): void;
  /** Makes a theme of the Operator's from another, and opens its file. */
  onMakeTheme(from: string, name: string): void;
  /** Opens a file of the config folder, by its path there. */
  onOpen(path: string): void;
}

/**
 * Settings: the groups on the left; on the right a search and each setting
 * with what it does and its control. It is drawn from the settings' schema,
 * and a change goes to the settings file at once.
 */
export function SettingsPlace(p: Props) {
  const { defs, settings, at } = p;
  const [query, setQuery] = useState("");
  const shown = defs.filter((d) => matches(d, query));
  const groups = groupsOf(shown);
  const groupOf = (key: string) => defs.find((d) => d.key === key)?.group;
  const [group, setGroup] = useState(() => (at && groupOf(at.key)) ?? groupsOf(defs)[0] ?? "");
  const nav = useRef<HTMLElement>(null);
  const onPress = usePlate(nav);
  const list = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  // A setting from Search Everywhere shows with the whole list around it, its control ready for the keys.
  const [found, setFound] = useState(at);
  if (found !== at) {
    setFound(at);
    if (at) {
      setQuery("");
      setGroup(groupOf(at.key) ?? group);
    }
  }
  useLayoutEffect(() => {
    const row = at && list.current?.querySelector<HTMLElement>(`[data-setting="${CSS.escape(at.key)}"]`);
    if (!row) return search.current?.focus();
    row.scrollIntoView({ block: "center" });
    // The chosen value, else the control's first part: never the button that brings back the default.
    const control = row.querySelector<HTMLElement>('[aria-pressed="true"]') ?? row.querySelector<HTMLElement>(".ctl button, .ctl input");
    control?.focus({ preventScroll: true });
  }, [at]);

  const scrolled = () => {
    const box = list.current;
    if (!box) return;
    const top = box.getBoundingClientRect().top;
    const tops = [...box.querySelectorAll<HTMLElement>("[data-group]")].map((g) => ({ group: g.dataset.group!, top: g.getBoundingClientRect().top - top }));
    setGroup((before) => groupOnScreen(before, tops, 0, box.clientHeight));
  };

  return (
    <div className="settings">
      <nav className="set-nav" aria-label="The groups of the settings" ref={nav} onPointerDown={onPress}>
        {groups.map((g) => (
          <button
            key={g}
            className="row"
            type="button"
            data-nav
            aria-current={g === group}
            onClick={() => {
              setGroup(g);
              list.current?.querySelector(`[data-group="${CSS.escape(g)}"]`)?.scrollIntoView({ block: "start" });
            }}
          >
            {g}
          </button>
        ))}
      </nav>
      <div className="set-main">
        <div className="set-head">
          <label className="filter">
            <Search />
            <span className="visually-hidden">Search the settings</span>
            <input
              ref={search}
              value={query}
              spellCheck={false}
              autoComplete="off"
              placeholder="Search the settings"
              onChange={(ev) => setQuery(ev.target.value)}
              onKeyDown={(ev) => {
                if (ev.key === "Escape" && query) {
                  ev.stopPropagation(); // the next Esc leaves Settings
                  setQuery("");
                }
              }}
            />
          </label>
          <span className="set-file">{p.file}</span>
          <button className="btn sm" type="button" title="Edit the settings file here, with completion and checks from its schema" onClick={() => p.onOpen(settingsFile)}>
            <FileJson />
            Open the file
          </button>
        </div>
        <div className="set-list" ref={list} onScroll={scrolled}>
          {groups.length === 0 && <p className="empty-state">No setting matches “{query.trim()}”.</p>}
          {groups.map((g) => (
            <section key={g} className="set-group" data-group={g} aria-label={g}>
              <h2>{g}</h2>
              <div className="sheet">
                {shown
                  .filter((d) => d.group === g)
                  .map((d) => (
                    <SettingRow key={d.key} def={d} found={d.key === at?.key} settings={settings} onDefault={p.onDefault}>
                      <SettingControl def={d} place={p} />
                    </SettingRow>
                  ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

/** A setting: its name, what it does and its key, its control, and the way back to its default when the file names it. */
function SettingRow({ def, found, settings, onDefault, children }: { def: SettingDef; found: boolean; settings: Props["settings"]; onDefault(key: string): void; children: ReactNode }) {
  // The layout's own button brings back its defaults.
  const resets = isSet(def, settings) && def.control !== "layout";
  return (
    <div className={found ? "setting found" : "setting"} data-setting={def.key}>
      <div className="what">
        <span className="nm">{def.title}</span>
        <span className="ds">{def.description}</span>
        <span className="key">
          {def.key}
          {resets && (
            <button type="button" title={`Back to the default: ${valueText(def, def.default)}`} onClick={() => onDefault(def.key)}>
              Default
            </button>
          )}
        </span>
      </div>
      {children}
    </div>
  );
}

function SettingControl({ def, place }: { def: SettingDef; place: Props }) {
  const value = valueOf(def, place.settings);
  const set = (v: unknown) => place.onSet(def.key, v);
  switch (def.control) {
    case "switch":
      return (
        <div className="ctl">
          <button className="switch" type="button" role="switch" aria-checked={value === true} aria-label={def.title} onClick={() => set(value !== true)} />
        </div>
      );
    case "choice":
      return (
        <div className="ctl seg-ctl" role="group" aria-label={def.title}>
          {def.choices.map((c) => (
            <button key={c.value} type="button" aria-pressed={c.value === value} onClick={() => c.value !== value && set(c.value)}>
              {c.label}
            </button>
          ))}
        </div>
      );
    case "number":
      return <ValueField def={def} value={value} read={(t) => parseNumber(def, t)} step={(n, s) => stepNumber(def, n, s)} onSet={set} />;
    case "slider":
      return <Slider def={def} value={Number(value)} onSet={set} />;
    case "text":
      return <ValueField def={def} value={value} read={parseText} onSet={set} />;
    case "theme":
      return <ThemeControl id={String(value)} place={place} onSet={set} />;
    case "layout":
      return <LayoutControl place={place} />;
  }
}

/**
 * A typed value. It goes to the file on Enter or when the field loses the
 * keys, not per letter: 1000 on the way to 10000 is a value too. Up and Down
 * step a number at once, and Esc brings back the value in use.
 */
function ValueField({ def, value, read, step, onSet }: { def: SettingDef; value: unknown; read(text: string): { value: unknown } | { fault: string }; step?(value: number, by: 1 | -1): number; onSet(value: unknown): void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const text = typed ?? String(value ?? "");
  const now = read(text);
  const fault = typed !== null && "fault" in now ? now.fault : "";
  const take = () => {
    if ("fault" in now) return; // it stays in the field, with its fault
    setTyped(null);
    if (now.value !== value) onSet(now.value);
  };
  const keys = (ev: KeyboardEvent<HTMLInputElement>) => {
    const by = ev.key === "ArrowUp" ? 1 : ev.key === "ArrowDown" ? -1 : null;
    if (ev.key === "Enter") take();
    else if (ev.key === "Escape" && typed !== null) {
      ev.stopPropagation(); // the next Esc leaves Settings
      setTyped(null);
    } else if (step && by !== null && "value" in now) {
      ev.preventDefault();
      const next = step(Number(now.value), by);
      setTyped(null);
      if (next !== value) onSet(next);
    }
  };
  return (
    <div className="ctl value">
      {fault && (
        <span className="set-fault" role="alert">
          It must be {fault}.
        </span>
      )}
      <label className={fault ? "val-field faulty" : "val-field"}>
        <span className="visually-hidden">{def.title}</span>
        <input value={text} inputMode={step ? "numeric" : undefined} spellCheck={false} autoComplete="off" aria-invalid={!!fault} onChange={(ev) => setTyped(ev.target.value)} onKeyDown={keys} onBlur={take} />
        {def.unit && <span className="unit">{def.unit}</span>}
      </label>
    </div>
  );
}

/** A number between two ends. Each step of a drag counts at once, so what it does shows while it moves; a mark stands at the default. */
function Slider({ def, value, onSet }: { def: SettingDef; value: number; onSet(value: number): void }) {
  const { min = 0, max = 100 } = def;
  const part = (v: number) => (v - min) / (max - min);
  const text = valueText(def, value);
  const places = { "--at": part(value), "--mark": part(Number(def.default)) } as CSSProperties;
  return (
    <div className="ctl slide-ctl">
      <input type="range" min={min} max={max} value={value} style={places} aria-label={def.title} aria-valuetext={text} onChange={(ev) => onSet(ev.target.valueAsNumber)} />
      <span className="at">{text}</span>
    </div>
  );
}

/** The themes as cards in their own colours, the files that are no theme, and Make a theme from the one on the screen. */
function ThemeControl({ id, place, onSet }: { id: string; place: Props; onSet(id: string): void }) {
  const { theme, themes, onMakeTheme, onOpen } = place;
  const [name, setName] = useState<string | null>(null);
  const all = themes?.themes ?? [];
  const make = () => {
    if (!theme || !name?.trim()) return;
    setName(null);
    onMakeTheme(theme.id, name.trim());
  };
  return (
    <>
      <div className="ctl">
        {theme && name === null && (
          <button className="btn sm" type="button" onClick={() => setName(`My ${theme.name}`)}>
            <Palette />
            Make a theme from {theme.name}
          </button>
        )}
        {name !== null && (
          <form
            className="make-theme"
            onSubmit={(ev) => {
              ev.preventDefault();
              make();
            }}
          >
            <label className="val-field wide">
              <span className="visually-hidden">The new theme's name</span>
              <input
                autoFocus
                value={name}
                placeholder="Its name"
                spellCheck={false}
                autoComplete="off"
                onFocus={(ev) => ev.target.select()}
                onChange={(ev) => setName(ev.target.value)}
                onKeyDown={(ev) => {
                  if (ev.key !== "Escape") return;
                  ev.stopPropagation();
                  setName(null);
                }}
              />
            </label>
            <button className="btn sm" type="submit" disabled={!name.trim()}>
              Make it
            </button>
          </form>
        )}
      </div>
      <div className="extra">
        {theme && theme.id !== id && (
          <p className="set-fault">
            The settings name {id}, which is no theme now, so {theme.name} is in use.
          </p>
        )}
        <div className="theme-cards">
          {all.map((t) => (
            <ThemeCard key={t.id} theme={t} chosen={t.id === id} onChoose={() => onSet(t.id)} onEdit={() => onOpen(themePath(t.id))} />
          ))}
        </div>
        {themes?.faults?.map((f) => (
          <p key={f.file} className="set-fault file">
            <TriangleAlert />
            <span>
              {f.file} is no theme: {f.fault}
            </span>
            {!f.file.startsWith("/") && (
              <button className="btn sm" type="button" onClick={() => onOpen(themePath(f.file))}>
                Open the file
              </button>
            )}
          </p>
        ))}
      </div>
    </>
  );
}

/** The hues that the card of a theme shows whose glass takes the Agent's colour. */
const cardHues = [255, 320, 48, 116, 180];

/** A theme, drawn as a small window with its own glass and well; one of the Operator's has a button that opens its file. */
function ThemeCard({ theme, chosen, onChoose, onEdit }: { theme: Theme; chosen: boolean; onChoose(): void; onEdit(): void }) {
  const { colors, glass, agent, ground } = theme;
  const lights = agent?.["light-a"] ? `linear-gradient(90deg, ${cardHues.map((h) => turned(agent["light-a"], h)).join(", ")})` : `radial-gradient(70% 80% at 8% -6%, ${glass["light-a"]}, transparent), radial-gradient(70% 80% at 102% 104%, ${glass["light-b"]}, transparent)`;
  return (
    <div className="theme-card">
      <button type="button" aria-pressed={chosen} onClick={onChoose}>
        <span className={`sw ${ground}`} aria-hidden="true">
          <i className="tone" style={{ background: `${lights}, ${glass.tint}` }} />
          <i className="pill" style={{ background: colors.accent }} />
          <i className="rows">
            <b style={{ background: glass["ink-2"] }} />
            <b style={{ background: glass.accent }} />
            <b style={{ background: glass.muted }} />
          </i>
          <i className="page" style={{ background: glass.well }}>
            <b style={{ background: colors["ink-2"] }} />
            <b style={{ background: colors.working }} />
            <b style={{ background: colors.waiting }} />
          </i>
        </span>
        <span className="nm">{theme.name}</span>
        {theme.own && <span className="ds">{theme.id}.json</span>}
      </button>
      {theme.own && (
        <button className="icon-btn edit" type="button" title={`Edit ${theme.id}.json`} onClick={onEdit}>
          <Pencil />
          <span className="visually-hidden">Edit {theme.name}</span>
        </button>
      )}
    </div>
  );
}

/** Each view with the slot it is in, whose menu moves it, and Reset the layout. */
function LayoutControl({ place }: { place: Props }) {
  return (
    <>
      <div className="ctl">
        <button className="btn sm" type="button" onClick={place.onResetLayout}>
          Reset the layout
        </button>
      </div>
      <div className="extra view-slots">
        {views.map((v) => {
          const Icon = viewIcons[v.id];
          return (
            <div key={v.id} className="view-slot">
              <Icon />
              <span className="name">{v.title}</span>
              <button
                className="slot-menu"
                type="button"
                aria-haspopup="menu"
                title={`Move ${v.title}`}
                onClick={(ev) => {
                  const r = ev.currentTarget.getBoundingClientRect();
                  place.onViewMenu(v.id, { x: r.left, y: r.bottom + 4 });
                }}
              >
                {slotNames[slotOf(place.layout, v.id)]}
                <ChevronDown />
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
}
