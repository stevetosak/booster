import { forwardRef, useLayoutEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from "react";

interface Props {
  /** The mark that it has, or most likely gets. */
  mark: ReactNode;
  /** What this is, above what is typed. */
  title: string;
  /** What is typed, large: a WayInput. */
  field: ReactNode;
  /** What stands at the right end. */
  beside?: ReactNode;
  /** What stands below what is typed. */
  children?: ReactNode;
}

/** The head of what becomes a Project or an Agent: its mark, large, and beside it its place or its name, as it is typed. */
export function Becomes({ mark, title, field, beside, children }: Props) {
  return (
    <header className="becomes">
      <span className="big">{mark}</span>
      <div>
        <h2>{title}</h2>
        {field}
        {children}
      </div>
      {beside}
    </header>
  );
}

type InputProps = InputHTMLAttributes<HTMLInputElement> & { value: string };

/**
 * A path or a name, large, as it is typed: the way to it quiet and its last part
 * bright. A field has one colour, so its text stands a second time over it, in
 * two. Where the text is longer than the field, it is bright as a whole.
 */
export const WayInput = forwardRef<HTMLInputElement, InputProps>(function WayInput({ value, ...input }, ref) {
  const box = useRef<HTMLSpanElement>(null);
  const [fits, setFits] = useState(true);
  useLayoutEffect(() => {
    const text = box.current!.lastElementChild!;
    setFits(text.scrollWidth <= text.clientWidth);
  }, [value]);
  const last = value.lastIndexOf("/") + 1;
  return (
    <span ref={box} className={fits ? "way-input" : "way-input long"}>
      <input ref={ref} value={value} spellCheck={false} autoComplete="off" {...input} />
      <span aria-hidden="true">
        <i>{value.slice(0, last)}</i>
        {value.slice(last)}
      </span>
    </span>
  );
});

/** A field in a sentence, as wide as its text. */
export function WordInput({ value, placeholder, ...input }: InputProps) {
  return (
    <span className="word-input">
      <input size={1} value={value} placeholder={placeholder} spellCheck={false} autoComplete="off" {...input} />
      <i aria-hidden="true">{value || placeholder}</i>
    </span>
  );
}
