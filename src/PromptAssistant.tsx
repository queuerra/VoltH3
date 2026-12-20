import { invoke } from "@tauri-apps/api/core";
import { ChevronDown, FolderOpen, WandSparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { asset } from "./api";
import { basename } from "./request";
import { promptInput, runWithFallback } from "./prompt";
import type { Studio } from "./useStudio";
import type { Mode } from "./workflow";

const labels = {
  runtime: "llama-server.exe",
  model: "VLM (.gguf)",
  projector: "mmproj (.gguf)",
};
type FileKey = keyof typeof labels;
type ModelFiles = Record<FileKey, string>;

// Resolve images through Tauri's preview scope, not an arbitrary path read command.
async function thumbnail(path: string) {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = asset(path);
  try {
    await image.decode();
    const canvas = document.createElement("canvas");
    const scale = Math.min(
      1,
      768 / Math.max(image.naturalWidth, image.naturalHeight),
    );
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas
      .getContext("2d")!
      .drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.9);
  } catch {
    throw Error(`Select the image again: ${basename(path)}`);
  }
}

export function PromptAssistant({ s }: { s: Studio }) {
  const [files, setFiles] = useState<ModelFiles>();
  const [source, setSource] = useState(
    () => localStorage.getItem("promptSource") || "api",
  );
  const external = source === "api";
  const [url, setUrl] = useState(
    () => localStorage.getItem("promptUrl") || "http://127.0.0.1:11434/v1",
  );
  const [key, setKey] = useState("");
  const [model, setModel] = useState(
    () => localStorage.getItem("promptModel") || "",
  );
  const [models, setModels] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [sendImages, setSendImages] = useState(false);
  const [wish, setWish] = useState("");
  const [cpu, setCpu] = useState(
    () => localStorage.getItem("vlmCpu") === "true",
  );
  const [result, setResult] = useState<{ mode: Mode; text: string }>();
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const cancelled = useRef(false);
  const { prompt, pictures, omitted } = promptInput(
    s.v,
    wish,
    !external || sendImages,
  );
  const server = { url: url.trim(), key: key.trim() };
  const ready = external
    ? !loading && server.url && model.trim()
    : files?.runtime && files.model && files.projector;
  const busy = s.prompting;
  async function select(pick?: FileKey) {
    try {
      setFiles(await invoke<ModelFiles>("vlm_files", { pick }));
      setError("");
    } catch (e) {
      setError(String(e));
    }
  }
  useEffect(() => {
    if (!external) void select();
  }, [external]);

  async function loadModels() {
    setLoading(true);
    setModels([]);
    setError("");
    setStatus("");
    try {
      const list = await invoke<string[]>("vlm_models", { server });
      setModels(list);
      if (list.length === 1 && !model.trim()) setModel(list[0]);
      setStatus(
        list.length
          ? `Models found: ${list.length}`
          : "No models found. Enter a model ID manually.",
      );
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }

  async function generate() {
    if (busy || s.locked || !ready) return;
    cancelled.current = false;
    s.setPrompting(true);
    setError("");
    setStatus("Preparing images…");
    try {
      const images: string[] = [];
      for (const { path } of pictures) {
        if (cancelled.current) return;
        images.push(await thumbnail(path));
      }
      if (cancelled.current) return;
      let fallback = false;
      let text: string;
      if (external) {
        setStatus("Generating a suggestion via the API…");
        text = await invoke<string>("generate_prompt", {
          api: { server, model: model.trim() },
          input: { prompt, images },
        });
        localStorage.setItem("promptUrl", server.url);
        localStorage.setItem("promptModel", model.trim());
      } else {
        text = await runWithFallback(cpu, async (useCpu) => {
          if (cancelled.current) throw Error("Canceled");
          fallback = useCpu && !cpu;
          setStatus(
            fallback
              ? "Insufficient VRAM. Retrying on CPU…"
              : `Starting the VLM and generating a suggestion (${useCpu ? "CPU" : "auto"})…`,
          );
          return invoke<string>("generate_prompt", {
            input: { prompt, images, cpu: useCpu },
          });
        });
      }
      if (!cancelled.current) {
        setResult({ mode: s.mode, text });
        setStatus(fallback ? "Used the CPU because VRAM was low." : "");
      }
    } catch (e) {
      setStatus("");
      if (!cancelled.current) setError(String(e));
    } finally {
      if (cancelled.current) setStatus("Canceled.");
      s.setPrompting(false);
    }
  }
  return (
    <details className="assistant">
      <summary>
        <ChevronDown />
        <WandSparkles />
        Generate prompt{busy && <small>Generating…</small>}
      </summary>
      <div
        className="row prompt-sources"
        role="group"
        aria-label="Prompt generation method"
      >
        {["api", "local"].map((mode) => (
          <button
            key={mode}
            aria-pressed={source === mode}
            disabled={busy || loading}
            onClick={() => {
              setSource(mode);
              localStorage.setItem("promptSource", mode);
              setError("");
              setStatus("");
            }}
          >
            {mode === "api" ? "OpenAI-compatible API" : "Start local VLM"}
          </button>
        ))}
      </div>
      {external ? (
        <>
          <div className="grid">
            <label>
              Base URL
              <input
                type="url"
                list="prompt-urls"
                value={url}
                disabled={busy || loading}
                onChange={(e) => {
                  setUrl(e.target.value);
                  setKey("");
                  setModels([]);
                  setModel("");
                  setSendImages(false);
                  setStatus("");
                  setError("");
                }}
              />
              <datalist id="prompt-urls">
                <option value="http://127.0.0.1:11434/v1">Ollama</option>
                <option value="http://127.0.0.1:8080/v1">llama-server</option>
              </datalist>
            </label>
            <label>
              API key (optional, never saved)
              <input
                type="password"
                autoComplete="off"
                value={key}
                disabled={busy || loading}
                onChange={(e) => setKey(e.target.value)}
              />
            </label>
          </div>
          <div className="row prompt-model">
            <label className="spacer">
              Model ID
              <input
                list="prompt-models"
                placeholder="Select or enter a model ID"
                disabled={busy || loading}
                value={model}
                onChange={(e) => setModel(e.target.value)}
              />
              <datalist id="prompt-models">
                {models.map((id) => (
                  <option key={id} value={id} />
                ))}
              </datalist>
            </label>
            <button
              disabled={busy || loading || !server.url}
              onClick={loadModels}
            >
              {loading ? "Loading…" : "Fetch models"}
            </button>
          </div>
          <label>
            <input
              type="checkbox"
              checked={sendImages}
              disabled={busy || loading}
              onChange={(e) => setSendImages(e.target.checked)}
            />
            Send thumbnails (vision models only)
          </label>
        </>
      ) : (
        <>
          <p>
            Choose a trusted llama.cpp runtime, a small vision model and its
            matching mmproj file. Compatible uncensored models also work.
            Download the files separately.
          </p>
          <div className="vlm-files">
            {(Object.keys(labels) as FileKey[]).map((key) => (
              <button
                key={key}
                disabled={busy}
                onClick={() => select(key)}
                title={files?.[key] || labels[key]}
              >
                <FolderOpen />
                <span>
                  {labels[key]}
                  <small>{basename(files?.[key] || "") || "Choose…"}</small>
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      <p>
        {external ? "The selected API receives" : "The local VLM uses"} your
        draft, instructions and generation settings
        {pictures.length > 0 &&
          ` plus ${pictures.length} thumbnail${pictures.length === 1 ? "" : "s"}`}
        .
        {omitted > 0 &&
          (pictures.length
            ? ` Additional images excluded: ${omitted}.`
            : " No images will be sent.")}
        {s.mode === "Ref2VA" &&
          " Video and audio are represented by tags only."}
      </p>
      <label>
        Instructions (optional)
        <textarea
          value={wish}
          disabled={busy}
          placeholder="Slowly pull back to reveal the city at dusk."
          onChange={(e) => setWish(e.target.value)}
        />
      </label>
      <div className="row">
        {!external && (
          <label>
            <input
              type="checkbox"
              checked={cpu}
              disabled={busy}
              onChange={(e) => {
                setCpu(e.target.checked);
                localStorage.setItem("vlmCpu", String(e.target.checked));
              }}
            />
            CPU only
          </label>
        )}
        <span className="spacer" />
        {busy ? (
          <button
            onClick={() => {
              cancelled.current = true;
              void invoke("stop_vlm").catch((e) => setError(String(e)));
            }}
          >
            Cancel
          </button>
        ) : (
          <button onClick={generate} disabled={!ready || s.locked}>
            <WandSparkles />
            Generate suggestion
          </button>
        )}
      </div>
      <p role="status" className={error ? "warn" : ""}>
        {error ||
          status ||
          (s.locked
            ? "Available when video processing finishes."
            : external
              ? "Connect to a running server such as Ollama (11434) or llama-server (8080)."
              : "Auto mode retries on CPU if VRAM runs out.")}
      </p>
      {result && (
        <>
          <label>
            {result.mode} suggestion
            <textarea
              rows={6}
              value={result.text}
              onChange={(e) => setResult({ ...result, text: e.target.value })}
            />
          </label>
          <button
            disabled={busy || !result.text.trim() || s.mode !== result.mode}
            onClick={() => s.change("prompt", result.text.trim())}
          >
            Apply to prompt
          </button>
        </>
      )}
    </details>
  );
}
