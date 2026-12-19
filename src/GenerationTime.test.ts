import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GenerationTime } from "./GenerationTime";

function render(seconds?: number) {
  return renderToStaticMarkup(createElement(GenerationTime, { seconds }));
}

test("generation time shows whole seconds, minutes and hours", () => {
  assert.equal(render(0.7), "<small>生成時間 1秒未満</small>");
  assert.equal(render(59.999), "<small>生成時間 59秒</small>");
  assert.equal(render(60), "<small>生成時間 1分0秒</small>");
  assert.equal(render(3723.5), "<small>生成時間 1時間2分3秒</small>");
});

test("old history and invalid server times omit the label", () => {
  for (const seconds of [undefined, -1, NaN, Infinity]) {
    assert.equal(render(seconds), "");
  }
});
