/**
 * The breath of the marks of working sessions (styles/base.css), all on one
 * clock. WebKitGTK draws the whole window for each step of each mark, so marks
 * that step together cost what one of them costs, and they also look calmer.
 */
const breath = "breathe";

export function breatheAsOne(page: Document): void {
  page.addEventListener("animationstart", (ev) => {
    if (ev.animationName !== breath) return;
    for (const a of (ev.target as Element).getAnimations()) if ((a as CSSAnimation).animationName === breath) a.startTime = 0;
  });
}
