import { base, initial, turbo, type Values } from "./parameters";
import { basename, type Model } from "./request";

export type Mode = "FL2VA" | "Ref2VA";
export function checkpointMode(name = ""): Mode | undefined {
  const id = basename(name);
  if (/ref2va/i.test(id)) return "Ref2VA";
  if (/fl2va/i.test(id)) return "FL2VA";
}
export function modeOf(v: Values): Mode {
  return checkpointMode(v.model) ?? (v.mode === "Ref2VA" ? "Ref2VA" : "FL2VA");
}
export function defaults(mode: Mode, model = ""): Values {
  return mode === "Ref2VA"
    ? { ...initial, mode, model, frames: "", audio: "" }
    : { ...initial, mode, model };
}
const pika: Values = {
  ...base,
  steps: "6",
  sampler: "lcm",
  shift: "12/3",
  lora: "pika_h3_flex_ref2va_v1_bf16.safetensors:1.0:fold",
  knots: "1.0,0.972973,0.923077,0.8,0.571429,0.333333,0.0",
};
const anyFlow: Values = {
  ...base,
  steps: "4",
  shift: "12/3",
  lora: "anyflow2_h3_ref2va_33b_4step_bf16.safetensors:1.0:fold",
  knots: "1.0,0.968944,0.905660,0.705882,0.0",
};
export const presets = {
  FL2VA: { Base: base, Turbo: turbo },
  Ref2VA: { Base: base, Pika: pika, AnyFlow: anyFlow },
};
export function presetFor(preset: Values, model: string): Values {
  if (preset === base) return base;
  const lora = /int4|w4a8|nvfp4/i.test(basename(model))
    ? preset.lora.replace(/:fold$/, ":branch")
    : preset.lora;
  // Clear startup LoRAs before loading a different distiller.
  return { ...preset, lora: `none\n${lora}` };
}

export function matchingModel(mode: Mode, models: Model[]) {
  const matches = models.filter(
    (m) =>
      checkpointMode(m.id) === mode &&
      (m.source === "active" || m.capabilities?.video !== false),
  );
  return matches.length === 1 ? matches[0].id : "";
}

// Use independent drafts: changing families must never upload the other draft's files.
export function selectWorkflow(
  v: Values,
  other: Values | null,
  mode: Mode,
  model: string,
) {
  const draft =
    modeOf(v) === mode
      ? v
      : other && modeOf(other) === mode
        ? other
        : defaults(mode);
  const next: Values = { ...draft, mode, model };
  for (const preset of Object.values(presets[mode])) {
    if (draft.lora === presetFor(preset, draft.model || "").lora)
      next.lora = presetFor(preset, model).lora;
  }
  return next;
}
