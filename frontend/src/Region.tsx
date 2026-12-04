import { CircleExclamationPoint } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { keepFocus } from "./input";

/** Why a region's drawing failed: the error's message, and its stack for a report. */
export interface Fault {
  message: string;
  detail: string;
}

interface Props {
  /** The region as its error view names it: "The main area". */
  name: string;
  /** What the region shows: when it changes, the region draws it again. */
  place?: string;
  /** Puts the error view in the region's box, when the region's parent is not that box. */
  frame?(view: ReactNode): ReactNode;
  /** A one-line error view, for a bar. */
  line?: boolean;
  /** Runs once the region drew again on Try again: it gives the keys back. */
  onAgain?(): void;
  /** Reloads the window; by default at once. */
  onReload?(): void;
  children?: ReactNode;
}

interface State {
  fault: Fault | null;
  place: string | undefined;
}

/**
 * A part of the window that a drawing fault takes down alone: it then shows
 * what failed, Try again and Reload the window in its place, and the rest of
 * the window goes on. A new place draws the region again.
 */
export class Region extends Component<Props, State> {
  state: State = { fault: null, place: this.props.place };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { fault: faultOf(error) };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.place === state.place ? null : { fault: null, place: props.place };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(`booster: ${this.props.name} failed:`, error);
    const components = info.componentStack?.trim();
    if (components) this.setState((s) => (s.fault ? { fault: { ...s.fault, detail: `${s.fault.detail}\n\nIn:\n${components}` } } : null));
  }

  render(): ReactNode {
    const { fault } = this.state;
    if (!fault) return this.props.children;
    const { name, frame, line, onReload = reload } = this.props;
    const again = () => this.setState({ fault: null }, () => this.props.onAgain?.());
    const view = <FaultView name={name} fault={fault} line={line} onAgain={again} onReload={onReload} />;
    return frame ? frame(view) : view;
  }
}

/** The fault of a thrown value, which need not be an Error. */
export function faultOf(error: unknown): Fault {
  if (error instanceof Error) return { message: error.message || error.name, detail: error.stack ?? `${error.name}: ${error.message}` };
  const text = typeof error === "string" ? error : safeString(error);
  return { message: text, detail: text };
}

function safeString(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function reload(): void {
  location.reload();
}

interface ViewProps {
  name: string;
  fault: Fault;
  line?: boolean;
  onAgain(): void;
  onReload(): void;
}

/** What failed, and the two ways back. */
export function FaultView({ name, fault, line, onAgain, onReload }: ViewProps) {
  const again = (
    <button className={line ? "btn sm" : "btn"} type="button" onMouseDown={keepFocus} onClick={onAgain}>
      Try again
    </button>
  );
  if (line) {
    return (
      <div className="fault line" role="alert" title={fault.message}>
        <CircleExclamationPoint />
        <span>
          {name} cannot be shown: {fault.message}
        </span>
        {again}
      </div>
    );
  }
  return (
    <div className="fault" role="alert">
      <CircleExclamationPoint />
      <strong>{name} cannot be shown.</strong>
      <p className="message">{fault.message}</p>
      <p>Try again draws it again. Reload the window starts the page again; the sessions go on in the core, and the files with edits are saved first.</p>
      <div className="actions">
        {again}
        <button className="btn primary" type="button" onMouseDown={keepFocus} onClick={onReload}>
          Reload the window
        </button>
      </div>
      <details>
        <summary>Details</summary>
        <pre>{fault.detail}</pre>
      </details>
    </div>
  );
}
