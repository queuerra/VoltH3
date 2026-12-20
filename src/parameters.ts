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
  f("first-frame", "開始フレーム", "", "image"),
  f("last-frame", "終了フレーム", "", "image"),
];
export const modelField = model(
  "model",
  "モデル / Checkpoint",
  "サーバーの既定モデル",
);
export const basics = [
  choose(
    "size",
    "解像度",
    "auto 0.5mp 0.92mp 768x448 1024x576 1280x704 1312x736 704x1280 736x1312 960x960",
    true,
  ),
  n("frames", "フレーム数", "自動"),
  choose(
    "sampler",
    "サンプラー",
    "euler lcm piflow res_2s euler_ancestral res_multistep dpmpp_2m dpmpp_2m_sde er_sde dpmpp_3m_sde",
  ),
  n("steps", "ステップ"),
  n("cfg", "CFG"),
  f("seed", "シード", "-1 = ランダム"),
  choose("audio", "音声", "generate none forced", true),
  f("shift", "シフト V/A", "12/3"),
];
export const groups = [
  group(
    "出力サイズ・長さ",
    n("width", "幅 px", "32の倍数"),
    n("height", "高さ px", "32の倍数"),
    n("megapixels", "画素数 MP"),
    n("seconds", "秒数", "最大120秒"),
  ),
  group(
    "サンプリング・ガイダンス",
    f("knots", "シグマ列", "1.0,0.9,…,0.0", "area"),
    f("guidance", "ガイダンス", "linear / zero-star / apg"),
    f("slg", "Skip-Layer Guidance", "7,8,9"),
    n("resume-step", "再開ステップ"),
    choose("spectral", "Spectral Tracing", "off on speed", true),
  ),
  group(
    "LoRA・モデル拡張",
    model("lora", "LoRA", "名前:強度:fold / branch", true),
    model("dial", "Dial", "名前:強度:hold", true),
    model("refmod", "RefMod", "名前:強度:複製数", true),
    model("upscaler", "アップスケーラー", "relayvsr / seedvr2"),
    model("latent-upscaler", "潜在アップスケーラー", "名前:x2"),
  ),
  group(
    "参照・キーフレーム",
    media("input_reference", "入力参照"),
    media("refs", "追加の参照", "画像・動画・音声", true),
    f("pins", "固定位置", "0,none,72"),
    n("keyframe-until", "固定の終了 σ"),
    n("guide-megapixels", "動画参照 MP"),
    n("sheet-megapixels", "画像参照 MP"),
    choose("ref-tokens", "参照トークン", "full codec pcrg", true),
    media("ref-mask", "参照マスク"),
    flag("ref-vlm-drop", "VLM 枝刈り"),
    choose("ref-cache", "参照キャッシュ", "off auto dna", true),
    flag("remake", "Remake"),
  ),
  group(
    "編集・マスク・制御",
    media("canvas", "キャンバス"),
    media("mask", "マスク"),
    flag("mask_invert", "マスク反転"),
    n("mask_grow", "拡張 px", "0–256"),
    n("mask_feather", "ぼかし px", "0–256"),
    n("denoise", "ノイズ除去", "0 < d ≤ 1"),
    choose("diff-diffusion", "差分拡散", "auto on off"),
    flag("facefix", "FaceFix"),
    model("controlnet", "ControlNet", "名前:強度:開始:終了"),
    media("control", "制御メディア"),
    media("dub", "吹き替え用動画"),
  ),
  group(
    "動画の延長・長尺",
    media("extend", "延長元", "ファイル|:73:at=0", true),
    n("window-frames", "窓のフレーム数"),
    n("window-overlap", "オーバーラップ"),
    choose("window-rope", "RoPE", "local global"),
    choose("window-blend", "ブレンド", "auto pin average", true),
  ),
  group(
    "高速化・Spark",
    flag("spark", "Spark"),
    n("spark-warmup", "ウォームアップ", "0.12"),
    n("spark-min-rows", "最小行数", "12288"),
    n("spark-topk", "Top K", "0.15"),
    n("spark-tau", "Tau"),
    flag("spark-reblock-reuse", "ブロック順を再利用"),
    flag("swiglu-quant", "SwiGLU 量子化"),
  ),
  group(
    "ステップキャッシュ",
    choose(
      "step-cache",
      "キャッシュ方式",
      "off reuse tea taylor reuse+tea reuse+taylor liteca",
      true,
    ),
    n("step-cache-thresh", "閾値"),
    n("step-cache-alpha", "α"),
    flag("reuse", "再利用"),
    f("reuse-schedule", "再利用スケジュール"),
    n("reuse-blocks", "再利用ブロック数"),
    n("reuse-anchor", "アンカー"),
  ),
  group(
    "MP4 エンコード",
    choose("video-codec", "コーデック", "auto libx264 h264_nvenc"),
    choose("pix-fmt", "ピクセル形式", "yuv420p yuv444p"),
    n("crf", "CRF / CQ", "0–51"),
    choose(
      "video-preset",
      "プリセット",
      "ultrafast superfast veryfast faster fast medium slow slower veryslow placebo p1 p2 p3 p4 p5 p6 p7",
      true,
    ),
  ),
  group(
    "追加パラメーター",
    f("remix", "Remix 元のジョブ ID", "vid_…"),
    f("options", "options（1行に1項目）", "key=value", "area"),
    f(
      "extra",
      "追加 JSON（同名の項目を上書き）",
      '{"images": [], "audios": []}',
      "area",
    ),
  ),
];
export const launchGroups = [
  group(
    "モデルの場所",
    f("models", "モデルルート", "diffusion_models などの親", "folder"),
    model("checkpoint", "チェックポイント"),
    model("text-encoder", "テキストエンコーダー"),
    f("tokenizer", "トークナイザー", "", "folder"),
    model("video-vae", "動画 VAE"),
    model("video-vae-decode", "動画デコーダー"),
    model("audio-vae", "音声 VAE"),
    model("image-vae", "画像 VAE"),
    model("plato-key", "Plato Key"),
    model("dwd-adapter", "DWD アダプター"),
    f("preset", "プリセット", "", "file"),
  ),
  group(
    "GPU・メモリ・量子化",
    n("device", "CUDA デバイス", "0"),
    f("vram-budget", "VRAM 上限", "auto / 7gb"),
    f("ram-budget", "RAM 上限", "auto / 24gb"),
    f("gpu-limit", "GPU 使用率", "100%"),
    f("spill-dir", "退避先", "", "folder"),
    f("quant", "量子化（1行に1項目）", "dit=w4a8\ntext=int8", "area", true),
    f("residency", "常駐モード"),
    f("refiner-residency", "Refiner 常駐"),
    f("qkv-chunk", "QKV チャンク"),
    choose("cuda-graph", "CUDA Graph", "off on auto"),
    flag("encode-cache", "エンコードキャッシュ"),
    flag("preload-codecs", "コーデック事前読込"),
    flag("strict-fastpath", "Strict Fastpath"),
  ),
  group(
    "サーバー・保存期間",
    f("listen", "待ち受け", "127.0.0.1:8765"),
    f("api-key-file", "API キーファイル", "", "file"),
    f("cors-origin", "CORS Origin"),
    f("work-dir", "作業フォルダー", "", "folder"),
    n("job-ttl-s", "保持時間（秒）", "3600"),
    n("max-work-mb", "容量上限 MB"),
    n("max-body-mb", "受信上限 MB", "256"),
    n("max-queue", "ジョブ上限", "64"),
    choose("log-format", "ログ形式", "text json"),
    flag("allow-local-paths", "サーバー上の素材パスを許可"),
    flag("allow-legacy-render", "旧 API"),
    flag("offline", "オフライン"),
  ),
  group(
    "その他の起動オプション",
    model("act-scales", "活性化スケール"),
    f("hessians", "Hessians", "", "folder"),
    f("capture-hessians", "Hessians 出力", "", "folder"),
    f("format", "形式"),
    flag("hadamard", "Hadamard"),
    flag("one-shot", "One Shot"),
    flag("decode", "デコード"),
    f("preview", "プレビュー"),
    n("stop-after-step", "停止ステップ"),
    n("av-lambda", "AV λ"),
    f("keep-int8-blocks", "INT8 維持ブロック"),
    f("args", "追加引数（1行に1項目）", "key=value", "area"),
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
