// The window's first picture waits only for what is imported here. The page, which is far larger, comes after it.
import "./theme/tokens.css";
import "./styles/base.css";
import "./styles/glass.css";
import "./styles/frame.css";
import "./styles/opening.css";
import { openWindow } from "./start";

void openWindow().finally(() => import("./page")); // whatever comes of the opening
