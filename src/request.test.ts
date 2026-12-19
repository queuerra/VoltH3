import test from "node:test";
import assert from "node:assert/strict";
import { request, command, roundedFrames, payload } from "./request";
import { initial, turbo, allFields, launchGroups } from "./parameters";
const model = "minimax-h3-fl2va-int4.safetensors";
const path = ["E:", "my models", model].join(String.fromCharCode(92));
const models = [{ id: model, capabilities: { video: true } }];
const draft = { ...initial, model: path, prompt: "camera motion" };
test("Base keeps 25 steps and never posts model paths or startup-only fields", () => {
  const data = request(
    { ...draft, quant: "dit=w4a8", "video-vae": "local", "vram-budget": "7gb" },
    models,
  );
  assert.equal(data.model, model);
  assert.equal(data.steps, 25);
  assert.equal(data.frames, 73);
  assert.equal(data.cfg, 1);
  assert.deepEqual(data.lora, ["none"]);
  assert.ok(!("quant" in data || "video-vae" in data || "vram-budget" in data));
  assert.throws(() => request(draft, []), /v1\/models/);
  assert.equal(
    request(draft, [{ id: model, source: "active" }]).model,
    undefined,
  );
});
test("FL2VA Turbo keeps schedule and both uploads, does not reset knots via steps", () => {
  const b = request(
    { ...draft, ...turbo, "first-frame": "@a.png", "last-frame": "@b.png" },
    models,
  );
  assert.equal(b.steps, undefined);
  assert.equal(String(b.knots).split(",").length, 9);
  assert.deepEqual(b["first-frame"], { $upload: "a.png", suffix: "" });
  assert.deepEqual(b["last-frame"], { $upload: "b.png", suffix: "" });
});
test("repeatable extensions, options and typed reference modifiers", () => {
  const b = request(
    {
      ...draft,
      lora: "a.safetensors:1:fold\nb.safetensors:0.7:branch",
      refs: "@p.png|1mp|0..1|prompt",
      extend: "@x.mp4|:5:at=0",
      options: "spark=on\nstep-cache=tea",
      extra: '{"crf":0}',
    },
    models,
  );
  assert.deepEqual(b.lora, [
    "a.safetensors:1:fold",
    "b.safetensors:0.7:branch",
  ]);
  assert.equal(b.crf, 0);
  assert.deepEqual(b.refs, [
    {
      data: { $upload: "p.png", suffix: "" },
      size: "1mp",
      window: "0..1",
      prompt_only: true,
    },
  ]);
  assert.deepEqual(b.extend, [{ $upload: "x.mp4", suffix: ":5:at=0" }]);
  assert.deepEqual(b.options, ["spark=on", "step-cache=tea"]);
});
test("seed is lossless, geometry follows H3 17k+5, zero and off are not lost", () => {
  const seed = "18446744073709551615";
  const b = payload({ seed, crf: "0", mask_invert: "off", spark: "off" });
  assert.deepEqual(b, { seed, crf: 0, mask_invert: false, spark: "off" });
  assert.equal(roundedFrames({ frames: "20" }), 22);
  assert.equal(roundedFrames({ frames: "73" }), 73);
  assert.throws(() => request({ ...draft, width: "512" }, models));
  assert.throws(() => request({ ...draft, options: "xyz" }, models));
});
test("PowerShell quoting and repeatable quant", () => {
  const c = command({
    models: "D:/Tom's models",
    checkpoint: path,
    quant: "dit=w4a8\ntext=int8",
    offline: "on",
  });
  assert.equal(
    c,
    `tela serve --models 'D:/Tom''s models' --checkpoint '${path}' --quant 'dit=w4a8' --quant 'text=int8' --offline=on`,
  );
});
test("field keys are unique and separate from startup-only parameters", () => {
  const keys = allFields.map((f) => f.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(
    launchGroups.every((g) => g.fields.every((f) => !keys.includes(f.key))),
  );
});
