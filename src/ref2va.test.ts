import test from "node:test";
import assert from "node:assert/strict";
import { request } from "./request";
import { initial, turbo } from "./parameters";
import { readRef, writeRef, referenceLabels } from "./references";
import {
  defaults,
  matchingModel,
  modeOf,
  presetFor,
  presets,
  selectWorkflow,
} from "./workflow";

const model = "minimax_h3_ref2va_pruned_int8_convrot.safetensors";
const int4 = "minimax-h3-ref2va-int4.safetensors";
const fl = "minimax-h3-fl2va-int4.safetensors";
const models = [{ id: fl }, { id: model }];
const draft = {
  ...defaults("Ref2VA", `C:\\models\\${model}`),
  prompt: "<Picture 1> follows <Video 1>",
};

test("checkpoint detection, manual mode and independent saved drafts", () => {
  assert.equal(modeOf({}), "FL2VA");
  assert.equal(
    modeOf({ model: `C:\\fl2va\\${model.toUpperCase()}` }),
    "Ref2VA",
  );
  assert.equal(modeOf({ model: "custom", mode: "Ref2VA" }), "Ref2VA");
  assert.equal(matchingModel("Ref2VA", models), model);
  assert.equal(matchingModel("Ref2VA", [...models, { id: int4 }]), "");
  const first = { ...initial, ...turbo, model: fl, "first-frame": "@a.png" };
  const ref = selectWorkflow(first, null, "Ref2VA", model);
  assert.deepEqual(ref, defaults("Ref2VA", model));
  const saved = { ...ref, refs: "@b.mp4", prompt: "test" };
  const back = selectWorkflow(saved, first, "FL2VA", fl);
  assert.deepEqual(back, { ...first, mode: "FL2VA" });
  assert.deepEqual(selectWorkflow(back, saved, "Ref2VA", model), saved);
});

test("Ref2VA mixed uploads retain metadata, ordering and guide-derived defaults", () => {
  const lines = [
    "@E:\\face.jpg|max|0..2|prompt",
    "@guide.mp4|0.23mp",
    "@voice.wav",
    "@img.png||w2",
  ];
  for (const line of lines) assert.equal(writeRef(readRef(line)), line);
  assert.deepEqual(referenceLabels(lines), [
    "<Picture 1>",
    "<Video 1>",
    "<Audio 1>",
    "<Picture 2>",
  ]);
  assert.deepEqual(referenceLabels(lines, "@first.png", "vid_src"), [
    "<Picture 2>",
    "<Video 2>",
    "<Audio 1>",
    "<Picture 3>",
  ]);
  assert.equal(referenceLabels(lines, "", "", 1)[2], "<Audio 2>");
  const b = request(
    { ...draft, soundtracks: "1", refs: lines.join("\r\n"), pins: "none,22" },
    models,
  );
  assert.equal(b.model, model);
  assert.equal(b.pins, "none,22");
  for (const key of [
    "mode",
    "soundtracks",
    "first-frame",
    "last-frame",
    "frames",
    "seconds",
    "audio",
  ])
    assert.ok(!(key in b));
  const upload = (path: string) => ({ $upload: path, suffix: "" });
  assert.deepEqual(JSON.parse(JSON.stringify(b.refs)), [
    {
      data: upload("E:\\face.jpg"),
      size: "max",
      window: "0..2",
      prompt_only: true,
    },
    { data: upload("guide.mp4"), size: "0.23mp" },
    { data: upload("voice.wav") },
    { data: upload("img.png"), window: "w2" },
  ]);
});

test("Pika and AnyFlow schedules replace the startup LoRA and omit steps", () => {
  for (const [preset, sampler, steps, name] of [
    [presets.Ref2VA.Pika, "lcm", 6, "pika"],
    [presets.Ref2VA.AnyFlow, "euler", 4, "anyflow2"],
  ] as const) {
    const v = { ...draft, ...presetFor(preset, model) };
    const b = request(v, models);
    assert.equal(b.steps, undefined);
    assert.equal(b.sampler, sampler);
    assert.equal(b.cfg, 1);
    assert.equal(b.shift, "12/3");
    assert.equal(String(b.knots).split(",").length, steps + 1);
    assert.deepEqual(b.lora, ["none", preset.lora]);
    const changed = selectWorkflow(v, null, "Ref2VA", int4);
    assert.match(changed.lora, new RegExp(`${name}.*:branch$`));
    assert.equal(
      request(changed, [{ id: int4, source: "active" }]).model,
      undefined,
    );
  }
});

test("reject invalid modifiers, pin conflicts and ambiguous forced audio before uploading", () => {
  for (const [refs, pattern] of [
    ["@clip.mp4|736x1312", /video reference size/],
    ["@a.wav|||prompt", /Audio references/],
    ["@a.png|||oops", /reference format/],
    ["@a.jpg|0mp", /image size/],
  ] as const)
    assert.throws(() => request({ ...draft, refs }, models), pattern);
  assert.throws(
    () => request({ ...draft, refs: "@a.jpg|||prompt", pins: "0" }, models),
    /pins/,
  );
  const videos = "@a.mov\n@b.webm";
  assert.throws(
    () => request({ ...draft, refs: videos, audio: "forced" }, models),
    /forced/,
  );
  assert.throws(
    () => request({ ...draft, refs: videos, "ref-tokens": "pcrg:0.7" }, models),
    /pcrg/,
  );
  assert.throws(
    () =>
      request(
        { ...draft, refs: "@a.wav\n@b.ogg", audio: "forced:1s-2s" },
        models,
      ),
    /forced/,
  );
  assert.equal(
    request(
      { ...draft, refs: videos + "\n@voice.wav", audio: "forced" },
      models,
    ).audio,
    "forced",
  );
  assert.equal(
    request({ ...draft, refs: videos, audio: "generate" }, models).audio,
    "generate",
  );
});

test("reference limits include remix, input_reference and typed JSON overrides", () => {
  const refs = Array(16).fill("@a.mp4").join("\n");
  assert.doesNotThrow(() => request({ ...draft, refs }, models));
  assert.throws(
    () => request({ ...draft, refs, remix: "vid_1" }, models),
    /16/,
  );
  assert.throws(
    () => request({ ...draft, refs, input_reference: "@b.mov" }, models),
    /16/,
  );
  assert.throws(
    () =>
      request(
        {
          ...draft,
          extra: JSON.stringify({ audios: Array(17).fill("voice.wav") }),
        },
        models,
      ),
    /16/,
  );
});
