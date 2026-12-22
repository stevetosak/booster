import { createRoot } from "react-dom/client";
import "@fontsource-variable/rethink-sans";
import "@fontsource-variable/jetbrains-mono";
import "@xterm/xterm/css/xterm.css";
import "./theme/tokens.css";
import "./styles/base.css";
import "./styles/frame.css";
import "./styles/rail.css";
import "./styles/tree.css";
import "./styles/tabs.css";
import "./styles/room.css";
import "./styles/activity.css";
import "./styles/past.css";
import "./styles/shells.css";
import "./styles/overview.css";
import "./styles/board.css";
import "./styles/dialogs.css";
import "./styles/popups.css";
import "./styles/offers.css";
import "./styles/states.css";
import "./styles/code.css";
import "./styles/diff.css";
import "./styles/ask.css";
import "./styles/settings.css";
import "./styles/setup.css";
import { App } from "./App";
import { Region } from "./Region";

createRoot(document.getElementById("root")!).render(
  <Region name="The window">
    <App />
  </Region>,
);
