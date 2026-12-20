import { readRef, validateRefs } from "./references";
import { allFields, launchGroups, type Values } from "./parameters";
export const lines = (v = "") =>
  v
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
export const basename = (path: string) =>
  path.replaceAll(String.fromCharCode(92), "/").split("/").pop() || "";
export type Model = {
  id: string;
  family?: string;
  source?: string;
  capabilities?: { video: boolean };
};
export function resolveModel(input: string, models: Model[]) {
  const id = basename(input.trim());
  if (!id || id === "default" || id === "tela") return id;
  const match = models.find((m) => m.id === id || m.id === id + ".safetensors");
  if (!match)
    throw Error(
      `Model "${id}" is missing from /v1/models. Check External launch settings under Connection and models.`,
    );
  if (match.capabilities?.video === false && match.source !== "active")
    throw Error("Select a model that supports video.");
  return match.id;
}
export function roundedFrames(v: Values) {
  const raw = Number(v.frames) || Math.round(Number(v.seconds) * 24);
  return raw > 0 ? Math.max(5, Math.ceil((raw - 5) / 17) * 17 + 5) : 0;
}
function asMedia(value: string) {
  if (!value.startsWith("@")) return value;
  const [path, suffix = ""] = value.slice(1).split("|");
  return { $upload: path, suffix };
}
function reference(value: string) {
  const { path, size, window, promptOnly, invalid } = readRef(value);
  if (!path || path === "@" || invalid)
    throw Error("Use the reference format @path|size|window|prompt.");
  return {
    data: asMedia(path),
    size: size || undefined,
    window: window || undefined,
    prompt_only: promptOnly || undefined,
  };
}
const notRequest = new Set(["remix", "extra"]);
export function payload(v: Values) {
  const data: Record<string, unknown> = {};
  if (v.prompt?.trim()) data.prompt = v.prompt;
  if (v["prompt-neg"]?.trim()) data["prompt-neg"] = v["prompt-neg"];
  for (const field of allFields) {
    const key = field.key,
      raw = v[key]?.trim();
    if (!raw || notRequest.has(key)) continue;
    function map(s: string): unknown {
      if (key === "refs") return reference(s);
      if (key === "mask_invert") return s === "on";
      if (field.kind === "image" || field.kind === "media") return asMedia(s);
      if (field.kind === "model") return basename(s);
      if (field.kind === "number") return Number(s);
      return s;
    }
    data[key] =
      field.many || key === "options" ? lines(raw).map(map) : map(raw);
  }
  // tela processes JSON keys in sorted order. A later steps resets the explicit knot ladder.
  if (data.knots) delete data.steps;
  if (v.extra?.trim()) {
    const extras = JSON.parse(v.extra);
    if (!extras || typeof extras !== "object" || Array.isArray(extras))
      throw Error("Extra JSON must be an object.");
    return { ...data, ...extras } as Record<string, unknown>;
  }
  return data;
}
export function request(v: Values, models: Model[]) {
  const body = payload(v);
  if (!String(body.prompt ?? "").trim() && !body.dub && !body.upscaler)
    throw Error("Enter a prompt.");
  if (body.model) {
    body.model = resolveModel(String(body.model), models);
    // The active-only checkpoint may live outside the server's search roots.
    if (models.some((m) => m.source === "active" && m.id === body.model))
      delete body.model;
  }
  if (body.seed != null && !/^(-1|random|\d+)$/.test(String(body.seed)))
    throw Error("Enter an integer seed.");
  if (body.frames && (!Number.isInteger(+body.frames) || +body.frames < 5))
    throw Error("Enter a whole number of frames (at least 5).");
  if (body.seconds && (+body.seconds <= 0 || +body.seconds > 120))
    throw Error("Duration must be greater than 0 and at most 120 seconds.");
  if (!!body.width !== !!body.height)
    throw Error("Specify both width and height.");
  if (
    (body.mask_invert || body.mask_grow || body.mask_feather) &&
    !body.mask &&
    !body.inpaint_mask
  )
    throw Error("Select a mask.");
  if (
    Array.isArray(body.options) &&
    body.options.some((s) => !/^[-\w]+=/.test(s))
  )
    throw Error("Enter one option per line in key=value format.");
  validateRefs(body, v.remix);
  return body;
}
const quote = (v: string) => `'${v.replaceAll("'", "''")}'`;
export function command(opts: Values) {
  const parts = ["tela serve"];
  const add = (k: string, s: string) => parts.push(`--${k} ${quote(s)}`);
  for (const field of launchGroups.flatMap((g) => g.fields)) {
    const k = field.key;
    const text = opts[k]?.trim();
    if (!text) continue;
    if (k === "args") {
      for (const line of lines(text)) {
        const match = /^([a-zA-Z0-9-]+)=(.+)$/.exec(line);
        if (!match) throw Error("Use key=value for each extra argument.");
        add(match[1], match[2]);
      }
    } else if (
      ["offline", "allow-local-paths", "allow-legacy-render"].includes(k)
    )
      parts.push(`--${k}=${text === "on" ? "on" : "off"}`);
    else for (const s of field.many ? lines(text) : [text]) add(k, s);
  }
  return parts.join(" ");
}
