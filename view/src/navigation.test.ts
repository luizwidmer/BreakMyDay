import assert from "node:assert/strict";
import { test } from "node:test";
import { viewHeight } from "./appearance.ts";
import { nextTabIndex } from "./navigation.ts";

test("keyboard navigation wraps and supports both ends of the tab strip", () => {
  assert.equal(nextTabIndex("ArrowLeft", 0, 7), 6);
  assert.equal(nextTabIndex("ArrowRight", 6, 7), 0);
  assert.equal(nextTabIndex("ArrowRight", 2, 7), 3);
  assert.equal(nextTabIndex("ArrowLeft", 3, 7), 2);
  assert.equal(nextTabIndex("Home", 4, 7), 0);
  assert.equal(nextTabIndex("End", 2, 7), 6);
});

test("native activation, sequential focus and vertical scrolling stay with the browser", () => {
  for (const key of ["Tab", "Enter", " ", "ArrowUp", "ArrowDown", "Escape"]) {
    assert.equal(nextTabIndex(key, 3, 7), null);
  }
});

test("fixed-height and fullscreen views fill the host viewport", () => {
  assert.equal(viewHeight({ containerDimensions: { width: 380, height: 450 } }), "100dvh");
  assert.equal(viewHeight({ displayMode: "fullscreen", containerDimensions: { maxHeight: 480 } }), "100dvh");
});

test("auto-sized views respect the inline host's maximum height", () => {
  assert.equal(viewHeight({ containerDimensions: { maxHeight: 480 } }), "min(480px, max(650px, 100dvh))");
  assert.equal(viewHeight({}), "max(650px, 100dvh)");
});
