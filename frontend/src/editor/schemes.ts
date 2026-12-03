/**
 * The schemes of the editor's models of files. A checkout's files have one
 * scheme. The files outside a checkout that it opened, as a definition in a
 * library leads to them, have a scheme per checkout: the checkout's language
 * server follows them, and the servers of the other checkouts do not.
 */

/** The scheme of the checkouts' files. */
export const fileScheme = "booster-file";

export class Schemes {
  private readonly outside = new Map<string, string>();

  /** The scheme of the files outside a checkout that the checkout opened. */
  outsideOf(dir: string): string {
    let scheme = this.outside.get(dir);
    if (!scheme) {
      scheme = `booster-out-${this.outside.size + 1}`;
      this.outside.set(dir, scheme);
    }
    return scheme;
  }
}
