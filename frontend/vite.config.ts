import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { xtermGround } from "./xterm-ground.ts";

// The page uses no Wails bindings: it talks to the core over loopback HTTP and
// WebSockets. Wails' runtime serves only the clipboard and the browser.
export default defineConfig({
  server: {
    host: "127.0.0.1",
    port: Number(process.env.WAILS_VITE_PORT) || 9245,
    strictPort: true,
  },
  plugins: [react(), xtermGround()],
  // The editor's theme test reads the tokens as text, and the styles test
  // the page's styles and the editor's.
  test: { css: { include: [/tokens\.css/, /src\/styles\/[\w-]+\.css/, /monaco-vscode-api\/vscode\/src\/vs\/.*\.css/] } },
});
