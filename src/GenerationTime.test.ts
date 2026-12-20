import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GenerationTime } from "./GenerationTime";

function render(seconds?: number) {
  return renderToStaticMarkup(createElement(GenerationTime, { seconds }));
}

test("generation time shows whole seconds, minutes and hours", () => {
  assert.equal(render(0.7), "<small>Generation time: under 1s</small>");
  assert.equal(render(59.999), "<small>Generation time: 59s</small>");
  assert.equal(render(60), "<small>Generation time: 1m 0s</small>");
  assert.equal(render(3723.5), "<small>Generation time: 1h 2m 3s</small>");
});

test("old history and invalid server times omit the label", () => {
  for (const seconds of [undefined, -1, NaN, Infinity]) {
    assert.equal(render(seconds), "");
  }
});
