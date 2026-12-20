import appIcon from "../src-tauri/icons/icon.png";
import { PromptAssistant } from "./PromptAssistant";
import { refTemplate } from "./prompt";
import { ReferenceInputs } from "./ReferenceInputs";
import { GenerationTime } from "./GenerationTime";
import { useState, useEffect, useRef } from "react";
import {
  ArrowLeftRight,
  ChevronDown,
  Cpu,
  Download,
  History,
  ImagePlus,
  Infinity,
  Settings2,
  X,
  Clapperboard,
  TextCursorInput,
  Plus,
  MonitorPlay,
} from "lucide-react";
import { Settings, Modal, type Props } from "./Panels";
import { useStudio } from "./useStudio";
import { frames } from "./parameters";
import { asset, pick, exportVideo } from "./api";
import { basename } from "./request";
function FramePreview({ path }: { path: string }) {
  const [missing, setMissing] = useState(false);
  return missing ? (
    <small className="warn">Select again</small>
  ) : (
    <img
      src={asset(path)}
      alt="Select again"
      onError={() => setMissing(true)}
    />
  );
}
function Keyframes({ s }: Props) {
  const { v, change } = s;
  const [revision, refresh] = useState(0);
  const [first, last] = frames.map((f) => v[f.key] || "");
  return (
    <>
      <h3>
        <Clapperboard />
        Keyframes <small>Optional</small>
        <span className="spacer" />
        <button
          className="plain"
          disabled={!first && !last}
          onClick={() =>
            s.setV({ ...v, "first-frame": last, "last-frame": first })
          }
        >
          <ArrowLeftRight />
          Swap
        </button>
        <button
          className="plain"
          disabled={!first}
          onClick={() => change("last-frame", first)}
        >
          <Infinity />
          Loop
        </button>
      </h3>
      <div className="cards">
        {frames.map((f) => {
          const path = v[f.key]?.slice(1);
          return (
            <div className="card" key={f.key}>
              <button
                title={path || f.label}
                onClick={async () => {
                  try {
                    const file = await pick("image");
                    if (file) {
                      change(f.key, "@" + file);
                      refresh((value) => value + 1);
                    }
                  } catch (e) {
                    s.error(String(e));
                  }
                }}
              >
                {path ? (
                  <FramePreview key={`${revision}:${path}`} path={path} />
                ) : (
                  <ImagePlus />
                )}
                <span>
                  {f.label}
                  <small>{path ? basename(path) : "Choose image"}</small>
                </span>
                {!path && <Plus />}
              </button>
              {path && (
                <button
                  className="remove"
                  title="Remove image"
                  onClick={() => change(f.key, "")}
                >
                  <X />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
function Inputs(props: Props) {
  const { s } = props;
  const { v, change } = s;
  const [neg, setNeg] = useState(false);
  const prompt = useRef<HTMLTextAreaElement>(null);
  const ref = s.mode === "Ref2VA";
  const insert = (text: string) => {
    const el = prompt.current!;
    const start = el.selectionStart;
    change(
      "prompt",
      el.value.slice(0, start) + text + el.value.slice(el.selectionEnd),
    );
    el.focus();
    requestAnimationFrame(() =>
      el.setSelectionRange(start + text.length, start + text.length),
    );
  };
  return (
    <section className="inputs">
      {ref ? (
        <>
          <ReferenceInputs s={s} insert={insert} />
          <details open={frames.some((f) => !!v[f.key])}>
            <summary>
              <ChevronDown />
              Opening and closing frames{" "}
              {frames.some((f) => v[f.key]) && "(selected)"}
            </summary>
            <Keyframes {...props} />
          </details>
        </>
      ) : (
        <Keyframes {...props} />
      )}
      <h3>
        <TextCursorInput />
        Prompt
        <span className="spacer" />
        {ref && !v.prompt && (
          <button className="plain" onClick={() => insert(refTemplate)}>
            Six-section template
          </button>
        )}
        <small>{v.prompt?.length || 0} chars</small>
      </h3>
      <textarea
        ref={prompt}
        className={ref ? "prompt ref-prompt" : "prompt"}
        aria-label="Prompt"
        placeholder={
          ref
            ? "The subject in <Picture 1> follows the motion of <Video 1>…"
            : "Describe the action, camera movement and ambient sound…"
        }
        value={v.prompt || ""}
        onChange={(e) => change("prompt", e.target.value)}
      />
      <PromptAssistant s={s} />
      <button className="plain neg" onClick={() => setNeg(!neg)}>
        <ChevronDown />
        Negative prompt {v["prompt-neg"] ? "•" : ""}
      </button>
      {neg && (
        <textarea
          placeholder="What to avoid (requires CFG > 1)"
          value={v["prompt-neg"] || ""}
          onChange={(e) => change("prompt-neg", e.target.value)}
        />
      )}
    </section>
  );
}
function Preview({ s, open }: Props) {
  const chosen = s.selected;
  return (
    <section className="viewer" aria-label="Video preview">
      {s.locked ? (
        <div className="progress">
          <MonitorPlay />
          <h2>
            {s.posting
              ? "Submitting"
              : s.saving
                ? "Saving"
                : s.paused
                  ? "Tracking paused"
                  : !s.ready
                    ? "Reconnecting"
                    : s.job?.status === "queued"
                      ? "Queued"
                      : "Generating"}{" "}
            · {s.job?.progress || 0}%{" "}
            {s.active?.id === s.job?.id && s.job?.status !== "queued" && (
              <GenerationTime seconds={s.job?.elapsed_s} />
            )}
          </h2>
          <progress max={100} value={s.job?.progress || 0} />
          <code>{s.active?.id}</code>
          <div className="row">
            {s.paused && (
              <button
                onClick={() => {
                  s.error("");
                  s.pause(false);
                }}
              >
                Retry
              </button>
            )}
            {!s.saving && s.active && (
              <button onClick={() => open("cancel")}>Cancel…</button>
            )}
          </div>
        </div>
      ) : chosen?.path ? (
        <video key={chosen.id} src={asset(chosen.path)} controls playsInline />
      ) : null}
    </section>
  );
}
export function App() {
  const s = useStudio();
  const [page, open] = useState("");
  const props = { s, open };
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") open("");
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);
  return (
    <>
      <header>
        <div className="brand">
          <img src={appIcon} width="36" height="36" alt="" />
          VoltH3
        </div>
        <nav>
          <span>
            <Clapperboard />
            Generate
          </span>
          <button onClick={() => open("history")}>
            <History />
            History
          </button>
        </nav>
        <span className="spacer" />
        {s.ready && s.health && (
          <span className="gpu" title={s.health.gpu}>
            <Cpu />
            Free VRAM {(s.health.vram_free_mb / 1024).toFixed(1)} GB
          </span>
        )}
        <button
          className="status"
          onClick={() => open("server")}
          title={s.failure || s.server.url}
        >
          <i className={s.ready ? "live" : ""} />
          {s.ready
            ? "tela connected"
            : s.failure
              ? "tela disconnected"
              : s.health
                ? "Loading"
                : "Connecting"}
        </button>
        <button title="Connection and models" onClick={() => open("server")}>
          <Settings2 />
        </button>
      </header>
      <main>
        <div className="workspace scroll">
          <div className="top">
            <h1>Video Studio</h1>
            <span className="tag">{s.mode}</span>
            <span className="spacer" />
            {!s.locked && (
              <GenerationTime seconds={s.selected?.elapsedSeconds} />
            )}
            {s.selected && !s.locked && (
              <button
                onClick={() =>
                  exportVideo(s.selected!.id).catch((e) => s.error(String(e)))
                }
              >
                <Download />
                Save as
              </button>
            )}
          </div>
          <Preview {...props} />
          <Inputs {...props} />
        </div>
        <Settings {...props} />
      </main>
      <Modal {...props} page={page} />
      {s.notice && (
        <div className="toast">
          {s.notice}
          <button onClick={() => s.error("")}>
            <X />
          </button>
        </div>
      )}
    </>
  );
}
