export type MediaKind = "image" | "video" | "audio";
export function mediaKind(path: string): MediaKind | undefined {
  if (/^data:image\/|\.(png|jpe?g|bmp|webp)(:|$)/i.test(path)) return "image";
  if (/^data:video\/|\.(mp4|webm|mov|mkv|avi)(:|$)/i.test(path)) return "video";
  if (/^data:audio\/|\.(wav|mp3|flac|ogg|m4a|aac)(:|$)/i.test(path))
    return "audio";
}

// Keep the legacy advanced editor and the visual list backed by the same lines.
export function readRef(line: string) {
  const [path, size = "", window = "", mode = "", ...tail] = line.split("|");
  return {
    path,
    size,
    window,
    promptOnly: mode === "prompt",
    invalid: !!tail.length || !!(mode && mode !== "prompt"),
  };
}
export function writeRef(ref: ReturnType<typeof readRef>) {
  return [ref.path, ref.size, ref.window, ref.promptOnly ? "prompt" : ""]
    .join("|")
    .replace(/\|+$/, "");
}
export function referenceLabels(
  lines: string[],
  input = "",
  remix = "",
  soundtracks = 0,
) {
  const counts = { image: 0, video: remix ? 1 : 0, audio: soundtracks };
  const first = mediaKind(input);
  if (first) counts[first]++;
  const tags = { image: "Picture", video: "Video", audio: "Audio" };
  return lines.map((line) => {
    const kind = mediaKind(readRef(line).path);
    return kind ? `<${tags[kind]} ${++counts[kind]}>` : "";
  });
}

// Include the leading input in the same numbering pass as the reference list.
export function referenceInfo(
  lines: string[],
  input = "",
  remix = "",
  soundtracks = "",
) {
  const entries = [input, ...lines].map((line) => readRef(line).path);
  const kinds = entries.map(mediaKind);
  const videos = kinds.filter((k) => k === "video").length + (remix ? 1 : 0);
  const offset = Math.max(
    0,
    Math.min(videos, Math.floor(Number(soundtracks) || 0)),
  );
  const labels = referenceLabels(entries, "", remix, offset);
  return { entries, kinds, videos, offset, labels };
}

// Validate the effective JSON (including advanced overrides) in tela's input order.
export function validateRefs(body: Record<string, unknown>, remix?: string) {
  let videos = remix ? 1 : 0,
    audios = 0,
    images = 0,
    unknown = false,
    promptVideos = 0;
  const pins = String(body.pins ?? "").split(",");
  for (const key of ["input_reference", "refs", "images", "videos", "audios"]) {
    const items = body[key];
    if (!items) continue;
    for (const item of Array.isArray(items) ? items : [items]) {
      const data = item?.data ?? item?.image_url ?? item;
      const kind = mediaKind(String(data?.$upload ?? data));
      const size = String(item?.size ?? "").trim();
      const prompt = item?.prompt_only;
      if (!kind) {
        unknown = true;
        continue;
      }
      if (kind === "audio") {
        audios++;
        if (size || item.window || prompt)
          throw Error(
            "音声参照にはサイズ・窓・プロンプト専用を指定できません。",
          );
        continue;
      }
      if (prompt && body.remake === "on")
        throw Error("Remake ではプロンプト専用の参照は使えません。");
      const mp = /^\d*\.?\d+mp$/i.test(size) && parseFloat(size) > 0;
      if (kind === "video") {
        videos++;
        if (prompt) promptVideos++;
        if (size && !mp)
          throw Error(
            "参照動画のサイズは 0.23mp など正の MP 値で指定してください。",
          );
      } else {
        if (size && !mp && !/^(match|max|[1-9]\d*x[1-9]\d*)$/i.test(size))
          throw Error(
            "参照画像のサイズは match / max / 0.92mp / 736x1312 などで指定してください。",
          );
        if (!unknown && prompt && /^\d+$/.test(pins[images]?.trim()))
          throw Error(
            `プロンプト専用の画像 ${images + 1} は pins で固定できません。`,
          );
        images++;
      }
    }
  }
  if (videos > 16 || audios > 16)
    throw Error("動画と単独音声の参照はそれぞれ最大16件です。");
  if (
    videos > 1 &&
    (body["ref-mask"] || /^pcrg/i.test(String(body["ref-tokens"])))
  )
    throw Error("複数の参照動画には ref-mask と pcrg は使えません。");
  if (/^forced(:|$)/i.test(String(body.audio))) {
    if (audios > 1)
      throw Error(
        "複数の音声参照には forced ではなく generate を指定してください。",
      );
    if (
      !audios &&
      !unknown &&
      (videos > 1 || (videos > 0 && videos === promptVideos))
    )
      throw Error(
        "forced には音声付きの参照動画1件、または別の音声ファイル1件が必要です。",
      );
  }
}
