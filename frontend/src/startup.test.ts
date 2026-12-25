import { expect, test } from "vitest";

/**
 * The window's first picture waits for all that main.ts imports, so the page,
 * a megabyte of script, comes after it. Monaco and its services are more
 * megabytes, which load with the first editor. No module that is there earlier
 * may import either; it loads them with import().
 */

const sources = import.meta.glob<string>(["./**/*.ts", "./**/*.tsx", "!./**/*.test.*"], { query: "?raw", import: "default", eager: true });

/** The modules that a source imports for their values; a type import and import() load nothing at the start. */
function imports(source: string): string[] {
  const from = [...source.matchAll(/^import\s+(?!type\b)[^;]*?from\s+"([^"]+)"|^import\s+"([^"]+)"/gm)];
  return from.map((m) => m[1] ?? m[2]);
}

/** The modules that load with a module of the page: its own by their path, a package by its name. */
function loadedWith(entry: string): Set<string> {
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const name of imports(sources[file] ?? "")) {
      const path = `.${new URL(name, new URL(file, "file:///")).pathname}`;
      const own = [`${path}.ts`, `${path}.tsx`].find((p) => p in sources);
      if (name.startsWith(".") && own) visit(own);
      else seen.add(name);
    }
  };
  visit(entry);
  return seen;
}

test("the first picture waits for no page", () => {
  const loaded = loadedWith("./main.ts");
  expect(loaded).toContain("./opening/opening.ts");
  expect(loaded).toContain("./platform.ts");
  expect([...loaded].filter((m) => /^react|xterm|App|\.tsx$/.test(m))).toEqual([]);
});

test("the page starts without Monaco", () => {
  const loaded = loadedWith("./page.tsx");
  expect(loaded).toContain("./App.tsx");
  expect(loaded).toContain("react");
  expect(loadedWith("./editor/Editors.ts")).toContain("monaco-editor"); // the walk would find it
  expect([...loaded].filter((m) => m === "monaco-editor" || m === "./editor/monaco.ts")).toEqual([]);
});
