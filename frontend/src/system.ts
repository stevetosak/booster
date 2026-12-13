/** The systems booster runs on, as the page tells them apart. */
export type System = "linux" | "macos";

/**
 * The system of this window. It is the one place where the page asks: the keys,
 * their labels and the terminals' habits follow from it. A test runs in no
 * window and gets Linux, on any machine.
 */
export const system: System = typeof document !== "undefined" && navigator.platform.startsWith("Mac") ? "macos" : "linux";
