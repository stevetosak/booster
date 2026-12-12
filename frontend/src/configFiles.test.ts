import { describe, expect, test } from "vitest";
import { configFiles, configPlace, configSchemas, makeSettingsFile, modelPath, settingsFile, themePath } from "./configFiles";
import { CoreError, type FileText } from "./core";

/** A config folder in memory, with the core's rule for a save over a changed file. */
function folder(files: Record<string, string> = {}) {
  const at = (path: string): FileText => ({ text: files[path], version: `v:${files[path]}` });
  return {
    files,
    core: {
      readConfigFile: async (path: string) => {
        if (!(path in files)) throw new CoreError("no such file", 404);
        return at(path);
      },
      saveConfigFile: async (path: string, text: string, base: string) => {
        if (base !== (path in files ? at(path).version : "")) throw new CoreError("changed on disk", 409);
        files[path] = text;
        return at(path);
      },
    },
  };
}

test("a code room reads and saves the config folder's files", async () => {
  const f = folder({ "themes/mine.json": "{}" });
  const files = configFiles(f.core);
  const read = await files.readFile(configPlace.project, configPlace.dir, "themes/mine.json");
  expect(read.text).toBe("{}");
  await files.saveFile(configPlace.project, configPlace.dir, "themes/mine.json", '{"name":"Mine"}', read.version);
  expect(f.files["themes/mine.json"]).toBe('{"name":"Mine"}');
  await expect(files.saveFile(configPlace.project, configPlace.dir, "themes/mine.json", "x", read.version)).rejects.toMatchObject({ status: 409 });
});

describe("makeSettingsFile", () => {
  test("makes an empty one when there is none", async () => {
    const f = folder();
    await makeSettingsFile(f.core);
    expect(JSON.parse(f.files[settingsFile])).toEqual({});
  });
  test("leaves the one there is, also a faulty one", async () => {
    const f = folder({ [settingsFile]: "{" });
    await makeSettingsFile(f.core);
    expect(f.files[settingsFile]).toBe("{");
  });
  test("says why the core cannot be asked", async () => {
    const core = { ...folder().core, readConfigFile: () => Promise.reject(new CoreError("no", 500)) };
    await expect(makeSettingsFile(core)).rejects.toMatchObject({ status: 500 });
  });
});

test("the editor's names of the files are no checkout's, and the schemas match them", () => {
  expect(themePath("mine")).toBe("themes/mine.json");
  expect(themePath("mine.json")).toBe("themes/mine.json");
  expect(modelPath(settingsFile)).toBe("/booster.settings.json");
  expect(modelPath(themePath("mine"))).toBe("/themes/mine.booster-theme.json");
  const [settings, theme] = configSchemas(["tosak-dark", "mine"]);
  expect(settings.fileMatch).toEqual(["booster.settings.json"]);
  expect(settings.schema).toMatchObject({ properties: { theme: { title: "Theme", examples: ["tosak-dark", "mine"] }, layout: {} } });
  expect(theme.fileMatch).toEqual(["*.booster-theme.json"]);
  expect(theme.schema).toMatchObject({ properties: { from: { examples: ["tosak-dark", "mine"] }, name: {} } });
});
