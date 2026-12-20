// tela v0.5.25: engine/options.cpp + models/h3/options.cpp. Blank = inherit.
export type Values = Record<string, string>;
export type Kind =
  | "text"
  | "number"
  | "flag"
  | "model"
  | "folder"
  | "file"
  | "media"
  | "image"
  | "select"
  | "area";
export type Field = {
  key: string;
  label: string;
  kind: Kind;
  hint?: string;
  choices?: string[];
  many?: boolean;
};
export type Group = { title: string; fields: Field[] };
const f = (
  key: string,
  label: string,
  hint = "",
  kind: Kind = "text",
  many = false,
): Field => ({ key, label, kind, hint, many });
const n = (key: string, label: string, hint = "") =>
  f(key, label, hint, "number");
const flag = (key: string, label: string) => f(key, label, "", "flag");
const choose = (
  key: string,
  label: string,
  options: string,
  free = false,
): Field => ({
  ...f(key, label, "", free ? "text" : "select"),
  choices: options.split(" "),
});
const model = (key: string, label: string, hint = "", many = false) =>
  f(key, label, hint, "model", many);
const media = (key: string, label: string, hint = "", many = false) =>
  f(key, label, hint, "media", many);
const group = (title: string, ...fields: Field[]): Group => ({ title, fields });
export const frames = [
  f("first-frame", "Opening frame", "", "image"),
  f("last-frame", "Closing frame", "", "image"),
];
export const modelField = model(
  "model",
  "Model / checkpoint",
  "Server default",
);
export const basics = [
  choose(
    "size",
    "Resolution",
    "auto 0.5mp 0.92mp 768x448 1024x576 1280x704 1312x736 704x1280 736x1312 960x960",
    true,
  ),
  n("frames", "Frames", "Auto"),
  choose(
    "sampler",
    "Sampler",
    "euler lcm piflow res_2s euler_ancestral res_multistep dpmpp_2m dpmpp_2m_sde er_sde dpmpp_3m_sde",
  ),
  n("steps", "Steps"),
  n("cfg", "CFG"),
  f("seed", "Seed", "-1 = random"),
  choose("audio", "Audio", "generate none forced", true),
  f("shift", "Shift V/A", "12/3"),
];
export const groups = [
  group(
    "Output size and duration",
    n("width", "Width (px)", "Multiple of 32"),
    n("height", "Height (px)", "Multiple of 32"),
    n("megapixels", "Megapixels"),
    n("seconds", "Seconds", "Up to 120 s"),
  ),
  group(
    "Sampling and guidance",
    f("knots", "Sigma schedule", "1.0,0.9,…,0.0", "area"),
    f("guidance", "Guidance", "linear / zero-star / apg"),
    f("slg", "Skip-Layer Guidance", "7,8,9"),
    n("resume-step", "Resume at step"),
    choose("spectral", "Spectral Tracing", "off on speed", true),
  ),
  group(
    "LoRA and model extensions",
    model("lora", "LoRA", "name:strength:fold / branch", true),
    model("dial", "Dial", "name:strength:hold", true),
    model("refmod", "RefMod", "name:strength:copies", true),
    model("upscaler", "Upscaler", "relayvsr / seedvr2"),
    model("latent-upscaler", "Latent upscaler", "name:x2"),
  ),
  group(
    "References and keyframes",
    media("input_reference", "Input reference"),
    media("refs", "Additional references", "Images, video or audio", true),
    f("pins", "Pin positions", "0,none,72"),
    n("keyframe-until", "End pinning at σ"),
    n("guide-megapixels", "Video guide (MP)"),
    n("sheet-megapixels", "Image sheet (MP)"),
    choose("ref-tokens", "Reference tokens", "full codec pcrg", true),
    media("ref-mask", "Reference mask"),
    flag("ref-vlm-drop", "VLM pruning"),
    choose("ref-cache", "Reference cache", "off auto dna", true),
    flag("remake", "Remake"),
  ),
  group(
    "Editing, masks and control",
    media("canvas", "Canvas"),
    media("mask", "Mask"),
    flag("mask_invert", "Invert mask"),
    n("mask_grow", "Grow (px)", "0–256"),
    n("mask_feather", "Feather (px)", "0–256"),
    n("denoise", "Denoise", "0 < d ≤ 1"),
    choose("diff-diffusion", "Differential diffusion", "auto on off"),
    flag("facefix", "FaceFix"),
    model("controlnet", "ControlNet", "name:strength:start:end"),
    media("control", "Control media"),
    media("dub", "Video to dub"),
  ),
  group(
    "Video extension and long clips",
    media("extend", "Source clip", "file|:73:at=0", true),
    n("window-frames", "Frames per window"),
    n("window-overlap", "Overlap"),
    choose("window-rope", "RoPE", "local global"),
    choose("window-blend", "Blend", "auto pin average", true),
  ),
  group(
    "Acceleration and Spark",
    flag("spark", "Spark"),
    n("spark-warmup", "Warmup", "0.12"),
    n("spark-min-rows", "Minimum rows", "12288"),
    n("spark-topk", "Top K", "0.15"),
    n("spark-tau", "Tau"),
    flag("spark-reblock-reuse", "Reuse block order"),
    flag("swiglu-quant", "SwiGLU quantization"),
  ),
  group(
    "Step cache",
    choose(
      "step-cache",
      "Cache mode",
      "off reuse tea taylor reuse+tea reuse+taylor liteca",
      true,
    ),
    n("step-cache-thresh", "Threshold"),
    n("step-cache-alpha", "α"),
    flag("reuse", "Reuse"),
    f("reuse-schedule", "Reuse schedule"),
    n("reuse-blocks", "Blocks to reuse"),
    n("reuse-anchor", "Anchor"),
  ),
  group(
    "MP4 encoding",
    choose("video-codec", "Codec", "auto libx264 h264_nvenc"),
    choose("pix-fmt", "Pixel format", "yuv420p yuv444p"),
    n("crf", "CRF / CQ", "0–51"),
    choose(
      "video-preset",
      "Preset",
      "ultrafast superfast veryfast faster fast medium slow slower veryslow placebo p1 p2 p3 p4 p5 p6 p7",
      true,
    ),
  ),
  group(
    "Additional parameters",
    f("remix", "Remix source job ID", "vid_…"),
    f("options", "Options (one per line)", "key=value", "area"),
    f(
      "extra",
      "Extra JSON (overrides matching keys)",
      '{"images": [], "audios": []}',
      "area",
    ),
  ),
];
export const launchGroups = [
  group(
    "Model paths",
    f("models", "Model root", "Parent of diffusion_models", "folder"),
    model("checkpoint", "Checkpoint"),
    model("text-encoder", "Text encoder"),
    f("tokenizer", "Tokenizer", "", "folder"),
    model("video-vae", "Video VAE"),
    model("video-vae-decode", "Video decoder"),
    model("audio-vae", "Audio VAE"),
    model("image-vae", "Image VAE"),
    model("plato-key", "Plato Key"),
    model("dwd-adapter", "DWD adapter"),
    f("preset", "Preset", "", "file"),
  ),
  group(
    "GPU, memory and quantization",
    n("device", "CUDA device", "0"),
    f("vram-budget", "VRAM limit", "auto / 7gb"),
    f("ram-budget", "RAM limit", "auto / 24gb"),
    f("gpu-limit", "GPU usage", "100%"),
    f("spill-dir", "Spill directory", "", "folder"),
    f(
      "quant",
      "Quantization (one per line)",
      "dit=w4a8\ntext=int8",
      "area",
      true,
    ),
    f("residency", "Residency mode"),
    f("refiner-residency", "Refiner residency"),
    f("qkv-chunk", "QKV chunk"),
    choose("cuda-graph", "CUDA Graph", "off on auto"),
    flag("encode-cache", "Encoding cache"),
    flag("preload-codecs", "Preload codecs"),
    flag("strict-fastpath", "Strict Fastpath"),
  ),
  group(
    "Server and retention",
    f("listen", "Listen address", "127.0.0.1:8765"),
    f("api-key-file", "API key file", "", "file"),
    f("cors-origin", "CORS Origin"),
    f("work-dir", "Working directory", "", "folder"),
    n("job-ttl-s", "Job retention (s)", "3600"),
    n("max-work-mb", "Storage limit (MB)"),
    n("max-body-mb", "Request limit (MB)", "256"),
    n("max-queue", "Queue limit", "64"),
    choose("log-format", "Log format", "text json"),
    flag("allow-local-paths", "Allow server-side media paths"),
    flag("allow-legacy-render", "Legacy API"),
    flag("offline", "Offline"),
  ),
  group(
    "Other launch options",
    model("act-scales", "Activation scales"),
    f("hessians", "Hessians", "", "folder"),
    f("capture-hessians", "Hessian output", "", "folder"),
    f("format", "Format"),
    flag("hadamard", "Hadamard"),
    flag("one-shot", "One Shot"),
    flag("decode", "Decode"),
    f("preview", "Preview"),
    n("stop-after-step", "Stop after step"),
    n("av-lambda", "AV λ"),
    f("keep-int8-blocks", "Blocks to keep in INT8"),
    f("args", "Extra arguments (one per line)", "key=value", "area"),
  ),
];
export const allFields = [
  modelField,
  ...frames,
  ...basics,
  ...groups.flatMap((g) => g.fields),
];
export const base: Values = {
  steps: "25",
  cfg: "1",
  sampler: "euler",
  shift: "6/3",
  knots: "",
  lora: "none",
};
export const turbo: Values = {
  ...base,
  steps: "8",
  lora: "minimax_h3_fl2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors:1.0:fold",
  knots:
    "1.0,0.976744,0.947368,0.909091,0.857143,0.782609,0.666667,0.461538,0.0",
};
export const initial: Values = {
  ...base,
  size: "0.5mp",
  frames: "73",
  seed: "-1",
  audio: "generate",
};
