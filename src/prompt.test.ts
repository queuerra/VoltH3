import test from "node:test";
import assert from "node:assert/strict";
import { promptInput, refTemplate, runWithFallback } from "./prompt";
import { initial } from "./parameters";

test("FL2VA: opening and closing roles, duration, and wish without paths", () => {
  const v = {
    ...initial,
    "first-frame": "@E:\\media\\start.png",
    "last-frame": "@E:\\media\\end.jpg",
    prompt: "At the shoreline",
    audio: "none",
  };
  const { prompt, pictures } = promptInput(v, "Pull back slowly");
  assert.deepEqual(
    pictures.map((p) => p.path),
    ["E:\\media\\start.png", "E:\\media\\end.jpg"],
  );
  assert.match(prompt, /opening frame, closing frame/);
  assert.match(prompt, /3\.04 seconds/);
  assert.match(prompt, /Silent video/);
  assert.match(prompt, /At the shoreline/);
  assert.match(prompt, /Pull back slowly/);
  assert.doesNotMatch(prompt, /media|\.jpg|subject_definitions/);
  assert.match(
    promptInput({ ...v, "last-frame": v["first-frame"] }, "").prompt,
    /Seamless loop/,
  );
  assert.equal(promptInput({}, "fly").pictures.length, 0);
});

test("Ref2VA: match UI numbering, limit vision input, preserve all tags", () => {
  const { prompt, pictures, omitted } = promptInput(
    {
      mode: "Ref2VA",
      remix: "vid_abc",
      input_reference: "@face.jpg",
      refs: "@guide.mov\n@cat.webp|max|0..1|prompt\n@voice.ogg\n@dog.bmp\n@hat.png\n@sky.png",
      soundtracks: "1",
    },
    "",
  );
  assert.deepEqual(
    pictures.map((p) => p.path),
    ["face.jpg", "cat.webp", "dog.bmp", "hat.png"],
  );
  assert.equal(omitted, 1);
  assert.ok(
    prompt.includes(
      "<Video 1>, <Picture 1>, <Video 2>, <Picture 2>, <Audio 2>, <Picture 3>, <Picture 4>, <Picture 5>",
    ),
  );
  assert.ok(prompt.includes(refTemplate));
  assert.doesNotMatch(prompt, /\.mov|\.webp|\.ogg|\.jpg|\.png/);
});

test("Retry only GPU memory failures once, never retry explicit CPU or other errors", async () => {
  const calls: boolean[] = [];
  assert.equal(
    await runWithFallback(false, async (cpu) => {
      calls.push(cpu);
      if (!cpu) throw "GPU_MEMORY";
      return "ok";
    }),
    "ok",
  );
  assert.deepEqual(calls, [false, true]);
  await assert.rejects(
    runWithFallback(true, async (cpu) => {
      calls.push(cpu);
      throw "GPU_MEMORY";
    }),
  );
  await assert.rejects(
    runWithFallback(false, async (cpu) => {
      calls.push(cpu);
      throw Error("missing mmproj");
    }),
    /missing mmproj/,
  );
  assert.deepEqual(calls, [false, true, true, false]);
});

test("Text-only requests omit thumbnails and image claims but retain reference tags", () => {
  const { prompt, pictures, omitted } = promptInput(
    {
      mode: "Ref2VA",
      "first-frame": "@start.jpg",
      refs: "@secret.png\n@motion.mp4",
      prompt: "A white flower",
    },
    "slow zoom",
    false,
  );
  assert.deepEqual(pictures, []);
  assert.equal(omitted, 2);
  assert.doesNotMatch(
    prompt,
    /Attached images|start.jpg|secret.png|motion.mp4/,
  );
  assert.match(prompt, /<Picture 1>, <Video 1>/);
  assert.match(prompt, /A white flower/);
  assert.match(prompt, /slow zoom/);
});
