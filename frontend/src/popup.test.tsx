import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { Menu, menuPlace } from "./popup";

describe("menuPlace", () => {
  const room = { width: 1000, height: 600 };
  const size = { width: 200, height: 120 };
  test("puts the menu at the point", () => expect(menuPlace({ x: 100, y: 50 }, size, room)).toEqual({ x: 100, y: 50 }));
  test("moves it in from the right and the bottom edge", () => expect(menuPlace({ x: 950, y: 580 }, size, room)).toEqual({ x: 796, y: 476 }));
  test("keeps its start in the window when it is larger than the window", () =>
    expect(menuPlace({ x: 10, y: 10 }, { width: 1200, height: 800 }, room)).toEqual({ x: 4, y: 4 }));
});

test("a menu names its commands, their keys and the groups", () => {
  const html = renderToStaticMarkup(
    <Menu
      label="The tab"
      at={{ x: 10, y: 20 }}
      items={[
        { label: "Rename", keys: "Ctrl+Shift+R", run() {} },
        { label: "Close others", disabled: true, ruleAbove: true, run() {} },
      ]}
      onDismiss={() => {}}
    />,
  );
  expect(html).toContain('role="menu" aria-label="The tab"');
  expect(html).toContain("left:10px;top:20px");
  expect(html).toContain('role="menuitem" tabindex="-1"><span>Rename</span><kbd>Ctrl+Shift+R</kbd>');
  expect(html).toContain('aria-disabled="true" class="rule"><span>Close others</span>');
});
