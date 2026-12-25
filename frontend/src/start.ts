/**
 * The start of the window. Its first picture is there before the page is, in
 * the frame and the colours that the window had last, with the opening in it.
 * The page is made below that. Once it is complete, the opening brings its
 * parts in (styles/opening.css).
 */

import { WindowFrame } from "./frame";
import { isCalm } from "./motion";
import { Opening } from "./opening/opening";
import { wails } from "./platform";
import { showLastLook } from "./theme/lastLook";

/** The window's frame, and the glass that it draws below the page. */
export const frame = new WindowFrame();

/** How long the window waits for a page that does not get complete, in ms, as when no core answers. The page then says so itself. */
const patience = 2000;

const root = document.documentElement;
let opening: Opening | null = null;
let stands = false;

/** Two pictures later the one that was asked for now is on the screen. A window that nobody sees draws none, and goes on after a while. */
const drawn = () =>
  new Promise<void>((done) => {
    requestAnimationFrame(() => requestAnimationFrame(() => done()));
    setTimeout(done, 300);
  });

/** Lets the parts be seen, at once: some of them have a fade for the map (map.css), which is not for this. */
function showParts(): void {
  root.dataset.shown = "at once";
  void root.offsetHeight; // the styles take it in
  root.dataset.shown = "";
}

/** Shows the window with the opening. Who wants no movement gets the window once its page is complete. */
export async function openWindow(): Promise<void> {
  wails.tone(showLastLook(root));
  const dress = () => (root.dataset.frame = frame.look.round ? "round" : "square");
  frame.onLook(dress);
  await wails.onFrame((state) => frame.take(state));
  dress();
  document.querySelector(".glass")?.classList.toggle("plain", !frame.look.glass);
  setTimeout(() => void pageStands(), patience);
  if (isCalm()) return;
  opening = new Opening(root.dataset.ground === "light" ? "light" : "dark");
  await drawn();
  wails.drawn();
}

/** The page has its theme and its sessions, so the window's parts come. From then on another theme comes slowly (tokens.css). */
export async function pageStands(): Promise<void> {
  if (stands) return;
  stands = true;
  await Promise.all([drawn(), opening?.rested]);
  showParts();
  if (opening) return opening.leave();
  await drawn();
  wails.drawn();
}
