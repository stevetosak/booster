import { execFileSync } from "node:child_process";
import { chmodSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { openPage, root, scratchHome } from "./scratch.mjs";

export async function openPageWithKalfa(scratch, kalfa, instance, prepare) {
  const { at, env } = scratchHome(scratch, instance);
  symlinkSync(kalfa, at("bin/kalfa"));
  writeFileSync(at("bin/claude"), `#!/bin/bash\n[ "$1" = --version ] && { echo "2.0.0 (stand-in)"; exit; }\n${readFileSync(join(root, "internal/session/ptyhost/testdata/claude-stand-in.sh"), "utf8")}`);
  chmodSync(at("bin/claude"), 0o755);
  const git = (dir, ...args) => execFileSync("git", args, { cwd: dir, env });
  prepare({ at, git });

  const agentsNow = () => JSON.parse(execFileSync("kalfa", ["agents", "list", "--json"], { env, encoding: "utf8" })).agents.map((a) => `${a.name} ${a.store}`);
  const onSocket = (method, path, body) =>
    new Promise((done, fail) => {
      const r = request({ socketPath: at(`run/booster-${instance}/core.sock`), path, method, headers: { "Content-Type": "application/json" } }, (res) => (res.resume(), done(res.statusCode)));
      r.on("error", fail);
      r.end(body && JSON.stringify(body));
    });
  return { at, git, agentsNow, onSocket, ...(await openPage({ at, env })) };
}
