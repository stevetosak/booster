import { expect, test } from "vitest";
import { applyEdit, textEdit } from "./edit";

test("the edit covers only what changed", () => {
  expect(textEdit("a\nb\nc\n", "a\nB\nc\n")).toEqual({ start: 2, end: 3, text: "B" });
  expect(textEdit("abc", "abXc")).toEqual({ start: 2, end: 2, text: "X" });
  expect(textEdit("abXc", "abc")).toEqual({ start: 2, end: 3, text: "" });
  expect(textEdit("same", "same")).toBeNull();
});

test("the edit makes the old text into the new one", () => {
  const texts = ["", "a", "aa", "aaa", "ab", "ba", "abab", "x\ny\n", "x\n\ny\n", "x\r\ny", "x\r\n\r\ny", "😀", "a😀b", "a😁b"];
  for (const old of texts) {
    for (const next of texts) {
      const e = textEdit(old, next);
      expect(e ? applyEdit(old, e) : old, `${JSON.stringify(old)} → ${JSON.stringify(next)}`).toBe(next);
    }
  }
});

test("a repeated part counts once, at the start and at the end", () => {
  // "aaa" to "aa": the common start takes two, so the end can take none of them.
  expect(textEdit("aaa", "aa")).toEqual({ start: 2, end: 3, text: "" });
});

test("the edit does not cut a surrogate pair or a CRLF", () => {
  expect(textEdit("a😀b", "a😁b")).toEqual({ start: 1, end: 3, text: "😁" });
  expect(textEdit("x\r\ny", "x\ny")).toEqual({ start: 1, end: 3, text: "\n" });
  expect(textEdit("x\ny", "x\r\ny")).toEqual({ start: 1, end: 2, text: "\r\n" });
});
