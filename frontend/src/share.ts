/** The question before text of a card goes to the Operator's other machines. No DOM, no React. */

import { ShareError, type Share } from "./core";

/** The Operator read what would go, and it stays. */
export class KeptHere extends Error {
  constructor() {
    super("its text stays on this machine");
  }
}

/**
 * Makes a call that can bring text to the Operator's other machines. The core
 * then refuses it and says what would go: ask shows that, and after a yes the
 * call is made again with it. Text that changed in between is asked about anew.
 */
export async function askedFirst<T>(call: (yes?: string) => Promise<T>, ask: (share: Share) => Promise<boolean>): Promise<T> {
  for (let yes: string | undefined; ; ) {
    try {
      return await call(yes);
    } catch (e) {
      if (!(e instanceof ShareError)) throw e;
      if (!(await ask(e.share))) throw new KeptHere();
      yes = e.share.yes;
    }
  }
}
