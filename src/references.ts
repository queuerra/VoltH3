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
            "Audio references do not support size, window or prompt-only settings.",
          );
        continue;
      }
      if (prompt && body.remake === "on")
        throw Error("Remake does not support prompt-only references.");
      const mp = /^\d*\.?\d+mp$/i.test(size) && parseFloat(size) > 0;
      if (kind === "video") {
        videos++;
        if (prompt) promptVideos++;
        if (size && !mp)
          throw Error(
            "Set the video reference size to a positive megapixel value such as 0.23mp.",
          );
      } else {
        if (size && !mp && !/^(match|max|[1-9]\d*x[1-9]\d*)$/i.test(size))
          throw Error(
            "Use a valid image size such as match, max, 0.92mp or 736x1312.",
          );
        if (!unknown && prompt && /^\d+$/.test(pins[images]?.trim()))
          throw Error(
            `Remove image ${images + 1} from pins or turn off Prompt only.`,
          );
        images++;
      }
    }
  }
  if (videos > 16 || audios > 16)
    throw Error("Use up to 16 video references and 16 standalone audio clips.");
  if (
    videos > 1 &&
    (body["ref-mask"] || /^pcrg/i.test(String(body["ref-tokens"])))
  )
    throw Error("Multiple video references do not support ref-mask or pcrg.");
  if (/^forced(:|$)/i.test(String(body.audio))) {
    if (audios > 1)
      throw Error(
        "Choose generate for multiple audio clips. The forced option requires one source.",
      );
    if (
      !audios &&
      !unknown &&
      (videos > 1 || (videos > 0 && videos === promptVideos))
    )
      throw Error(
        "The forced option requires one video with sound or one standalone audio clip.",
      );
  }
}
