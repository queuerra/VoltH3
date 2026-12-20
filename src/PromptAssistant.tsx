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
  model: "VLM 本体 (.gguf)",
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
    throw Error(`画像を選択し直してください: ${basename(path)}`);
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
          ? `${list.length} 件のモデルを取得しました。`
          : "モデルがありません。モデル ID を直接入力してください。",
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
    setStatus("画像を準備中…");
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
        setStatus("API で候補を生成中…");
        text = await invoke<string>("generate_prompt", {
          api: { server, model: model.trim() },
          input: { prompt, images },
        });
        localStorage.setItem("promptUrl", server.url);
        localStorage.setItem("promptModel", model.trim());
      } else {
        text = await runWithFallback(cpu, async (useCpu) => {
          if (cancelled.current) throw Error("中止");
          fallback = useCpu && !cpu;
          setStatus(
            fallback
              ? "VRAM 不足のため CPU で再試行中…"
              : `VLM を起動・生成中（${useCpu ? "CPU" : "自動"}）…`,
          );
          return invoke<string>("generate_prompt", {
            input: { prompt, images, cpu: useCpu },
          });
        });
      }
      if (!cancelled.current) {
        setResult({ mode: s.mode, text });
        setStatus(fallback ? "VRAM 不足のため CPU で生成しました。" : "");
      }
    } catch (e) {
      setStatus("");
      if (!cancelled.current) setError(String(e));
    } finally {
      if (cancelled.current) setStatus("中止しました。");
      s.setPrompting(false);
    }
  }
  return (
    <details className="assistant">
      <summary>
        <ChevronDown />
        <WandSparkles />
        プロンプトを生成{busy && <small>生成中…</small>}
      </summary>
      <div
        className="row prompt-sources"
        role="group"
        aria-label="プロンプトの生成方法"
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
            {mode === "api" ? "OpenAI 互換 API" : "ローカル VLM を起動"}
          </button>
        ))}
      </div>
      {external ? (
        <>
          <div className="grid">
            <label>
              ベース URL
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
              API キー（任意・保存しません）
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
              モデル ID
              <input
                list="prompt-models"
                placeholder="一覧から選択または直接入力"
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
              {loading ? "取得中…" : "モデル一覧を取得"}
            </button>
          </div>
          <label>
            <input
              type="checkbox"
              checked={sendImages}
              disabled={busy || loading}
              onChange={(e) => setSendImages(e.target.checked)}
            />
            縮小画像も送信する（画像対応モデルのみ）
          </label>
        </>
      ) : (
        <>
          <p>
            信頼できる llama.cpp と小型の視覚言語モデル、対応する画像用 mmproj
            を選択してください。無検閲版も指定できます。アプリはモデルを取得しません。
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
                  <small>{basename(files?.[key] || "") || "選択…"}</small>
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      <p>
        下書き・希望・生成条件
        {pictures.length > 0 && `と画像 ${pictures.length} 枚`}
        {external ? "を指定の API に送信します。" : "を使用します。"}
        {omitted > 0 &&
          (pictures.length
            ? `残りの画像 ${omitted} 枚は対象外です。`
            : "画像は送信しません。")}
        {s.mode === "Ref2VA" && "動画・音声はタグのみです。"}
      </p>
      <label>
        希望する内容（任意）
        <textarea
          value={wish}
          disabled={busy}
          placeholder="例：ゆっくりカメラを引いて、夕暮れの街並みを映す"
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
            CPU のみ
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
            中止
          </button>
        ) : (
          <button onClick={generate} disabled={!ready || s.locked}>
            <WandSparkles />
            候補を生成
          </button>
        )}
      </div>
      <p role="status" className={error ? "warn" : ""}>
        {error ||
          status ||
          (s.locked
            ? "動画の処理完了後に使用できます。"
            : external
              ? "起動済みの Ollama（11434）や llama-server（8080）などに接続します。"
              : "自動では VRAM 不足時に CPU で再試行します。")}
      </p>
      {result && (
        <>
          <label>
            {result.mode} の候補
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
            プロンプト欄に反映
          </button>
        </>
      )}
    </details>
  );
}
