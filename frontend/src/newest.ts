/**
 * Sends values one at a time, in the order they came: while one is on its way,
 * only the newest of the others waits for its turn, and rest is the least time
 * from the end of one to the next, in ms. So a slider floods nothing, and an
 * older value cannot arrive last. What it returns ends when the value, or a
 * newer one in its place, has arrived. No DOM, no React.
 */
export function newest<T>(send: (value: T) => Promise<unknown>, rest = 0): (value: T) => Promise<void> {
  let next: { value: T } | null = null;
  let run: Promise<void> | null = null;
  let free = 0; // when the next one may go
  const sendAll = async () => {
    while (next) {
      const wait = free - performance.now();
      if (wait > 0) await new Promise((done) => setTimeout(done, wait));
      const { value } = next;
      next = null;
      try {
        await send(value);
      } catch (e) {
        if (!next) {
          run = null;
          throw e;
        } // else the newer one decides
      } finally {
        free = performance.now() + rest;
      }
    }
    run = null;
  };
  return (value) => {
    next = { value };
    return (run ??= sendAll());
  };
}
