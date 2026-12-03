import { Bot, Check, CircleAlert, MessageCircleQuestion, NotebookPen, Send, Square, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { asking, quoteHead, turnKey, type AskState } from "./ask";
import type { AskQuote, AskTurn } from "./core";

type Renderer = typeof import("@codingame/monaco-vscode-api/vscode/vs/base/browser/markdownRenderer");

/** The editor's markdown renderer, which sanitizes; it loads with the drawer, not with the page. */
let renderer: Promise<Renderer> | null = null;
const loadRenderer = () => (renderer ??= import("@codingame/monaco-vscode-api/vscode/vs/base/browser/markdownRenderer"));

interface Props {
  state: AskState;
  /** A quote the next question asks about, in a new thread; null for a follow-up. */
  quote: AskQuote | null;
  /** How the drawer names the checkout. */
  where: string;
  /** The agents of the checkout, which can take an answer. */
  agents: number;
  /** The turns kept as notes, by turnKey. */
  kept: ReadonlySet<string>;
  /** Changes each time the drawer is to take the keys. */
  focusKey: number;
  onAsk(question: string): Promise<void>;
  onStop(): void;
  onDropQuote(): void;
  onKeep(turn: number): Promise<void>;
  onSend(turn: number): void;
  onLink(href: string): void;
  onClose(): void;
}

/**
 * The drawer of Ask about code: the checkout's thread, its quote and its turns,
 * the answer as it comes, and the field for the next question.
 */
export function AskDrawer({ state, quote, where, agents, kept, focusKey, onAsk, onStop, onDropQuote, onKeep, onSend, onLink, onClose }: Props) {
  const thread = quote ? null : state.thread;
  const busy = asking(state.thread);
  const [question, setQuestion] = useState("");
  const [error, setError] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const body = useRef<HTMLDivElement>(null);
  /** The body follows the answer while the Operator is at its end. */
  const atEnd = useRef(true);

  useEffect(() => field.current?.focus(), [focusKey]);

  useLayoutEffect(() => {
    const b = body.current;
    if (b && atEnd.current) b.scrollTop = b.scrollHeight;
  }, [thread, quote]);

  const ask = () => {
    const q = question.trim();
    if (!q || (busy && !quote)) return;
    setError("");
    onAsk(q).then(
      () => setQuestion(""),
      (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    );
  };

  const onKey = (ev: KeyboardEvent<HTMLTextAreaElement>) => {
    if (ev.key === "Enter" && !ev.shiftKey && !ev.nativeEvent.isComposing) {
      ev.preventDefault();
      ask();
    }
  };

  const hint = quote
    ? "Ask about this code; a new thread starts"
    : !thread
      ? "Ask about this checkout"
      : thread.running
        ? "Ask more; the same run goes on"
        : "Ask more; the conversation resumes";

  return (
    <aside
      className="drawer"
      aria-label="Ask about code"
      onKeyDown={(ev) => {
        if (ev.key === "Escape") {
          ev.stopPropagation();
          onClose();
        }
      }}
    >
      <header>
        <MessageCircleQuestion />
        <h2>Ask about code</h2>
        <button className="icon-btn" type="button" title="Close (Esc)" onClick={onClose}>
          <X />
          <span className="visually-hidden">Close</span>
        </button>
      </header>
      <div
        className="body"
        ref={body}
        onScroll={(ev) => {
          const b = ev.currentTarget;
          atEnd.current = b.scrollHeight - b.scrollTop - b.clientHeight < 24;
        }}
      >
        {quote && <Quote quote={quote} onDrop={onDropQuote} />}
        {thread?.quote && <Quote quote={thread.quote} />}
        {!quote && !thread && (
          <p className="ask-empty">
            Select code in the editor or in a review and press <kbd>Ctrl+Shift+Y</kbd>, or ask about the checkout below. Claude Code answers read-only: it reads the
            files and the git history, and changes nothing.
          </p>
        )}
        {thread?.turns.map((t, i) => (
          <TurnView
            key={turnKey(thread, i)}
            turn={t}
            last={i === thread.turns.length - 1}
            kept={kept.has(turnKey(thread, i))}
            where={where}
            agents={agents}
            onKeep={() => onKeep(i)}
            onSend={() => onSend(i)}
            onLink={onLink}
          />
        ))}
        {state.place && !state.live && state.thread && <p className="ask-note">The connection to the core is lost; connecting again…</p>}
      </div>
      <form
        className="ask-input"
        onSubmit={(ev) => {
          ev.preventDefault();
          ask();
        }}
      >
        <textarea ref={field} rows={2} value={question} placeholder={hint} aria-label={hint} onChange={(ev) => setQuestion(ev.target.value)} onKeyDown={onKey} />
        {busy && !quote ? (
          <button className="icon-btn" type="button" title="Stop the answer" onClick={onStop}>
            <Square />
            <span className="visually-hidden">Stop</span>
          </button>
        ) : (
          <button className="icon-btn" type="submit" title="Ask (Enter)" disabled={!question.trim()}>
            <Send />
            <span className="visually-hidden">Ask</span>
          </button>
        )}
      </form>
      {error && <p className="ask-error">{error}</p>}
    </aside>
  );
}

function Quote({ quote, onDrop }: { quote: AskQuote; onDrop?(): void }) {
  return (
    <figure className="quote" title={quote.path}>
      <figcaption>
        <span>{quoteHead(quote)}</span>
        {onDrop && (
          <button className="icon-btn" type="button" title="Ask without this code" onClick={onDrop}>
            <X />
            <span className="visually-hidden">Drop the quote</span>
          </button>
        )}
      </figcaption>
      <pre>
        <code>{quote.text}</code>
      </pre>
    </figure>
  );
}

interface TurnProps {
  turn: AskTurn;
  last: boolean;
  kept: boolean;
  where: string;
  agents: number;
  onKeep(): Promise<void>;
  onSend(): void;
  onLink(href: string): void;
}

function TurnView({ turn, last, kept, where, agents, onKeep, onSend, onLink }: TurnProps) {
  const [keeping, setKeeping] = useState(false);
  const answered = turn.answer.trim() !== "";
  const size = last ? "btn" : "btn sm";
  return (
    <section className="turn">
      <p className="q">{turn.question}</p>
      {answered && <Markdown text={turn.answer} onLink={onLink} />}
      {turn.state === "asking" && <Tools tools={turn.tools} answered={answered} />}
      {turn.state !== "asking" && turn.tools.length > 0 && (
        <details className="a-tools">
          <summary>
            {turn.tools.length} {turn.tools.length === 1 ? "look" : "looks"} at the code
          </summary>
          <Tools tools={turn.tools} answered />
        </details>
      )}
      {turn.state === "failed" && (
        <p className="ask-error">
          <CircleAlert />
          {turn.error || "Claude Code failed."}
        </p>
      )}
      {turn.state !== "asking" && (
        <p className="a-src">
          <Bot />
          {turn.state === "stopped" ? `Stopped after ${turn.seconds}\u00a0s.` : `Claude Code, read only, in ${where}, ${turn.seconds}\u00a0s. The sessions go on.`}
        </p>
      )}
      {turn.state !== "asking" && turn.state !== "failed" && answered && (
        <div className="acts">
          <button
            className={last ? `${size} primary` : size}
            type="button"
            disabled={kept || keeping}
            onClick={() => {
              setKeeping(true);
              const done = () => setKeeping(false);
              onKeep().then(done, done);
            }}
          >
            {kept ? <Check /> : <NotebookPen />}
            {kept ? "Kept as a note" : "Keep as a note"}
          </button>
          <button className={size} type="button" disabled={agents === 0} title={agents === 0 ? "No agent works in this checkout" : undefined} onClick={onSend}>
            <Bot />
            Send to an agent
          </button>
        </div>
      )}
    </section>
  );
}

/** What Claude Code read and ran for a turn. */
function Tools({ tools, answered }: { tools: AskTurn["tools"]; answered: boolean }) {
  if (tools.length === 0) return answered ? null : <p className="ask-note">Claude Code reads the code…</p>;
  return (
    <ul className="tools">
      {tools.map((t, i) => (
        <li key={i} title={t.detail}>
          <span className="name">{t.name}</span> {t.detail}
        </li>
      ))}
    </ul>
  );
}

/** An answer's markdown, rendered again as it grows. */
function Markdown({ text, onLink }: { text: string; onLink(href: string): void }) {
  const host = useRef<HTMLDivElement>(null);
  const [md, setMd] = useState<Renderer | null>(null);
  const link = useRef(onLink);
  link.current = onLink;

  useEffect(() => {
    let live = true;
    loadRenderer().then(
      (m) => live && setMd(m),
      (e: unknown) => console.warn("the markdown renderer:", e),
    );
    return () => {
      live = false;
    };
  }, []);

  useLayoutEffect(() => {
    const el = host.current;
    if (!md || !el) return;
    // Links open in the browser, never in the window's page.
    const r = md.renderMarkdown({ value: text }, { fillInIncompleteTokens: true, actionHandler: (href) => link.current(href) }, el);
    return () => r.dispose();
  }, [md, text]);

  return (
    <div className="a" ref={host}>
      {!md && <p>{text}</p>}
    </div>
  );
}
