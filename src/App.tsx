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
  Video,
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
    <small className="warn">要再選択</small>
  ) : (
    <img src={asset(path)} alt="再選択" onError={() => setMissing(true)} />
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
        キーフレーム <small>任意</small>
        <span className="spacer" />
        <button
          className="plain"
          disabled={!first && !last}
          onClick={() =>
            s.setV({ ...v, "first-frame": last, "last-frame": first })
          }
        >
          <ArrowLeftRight />
          入れ替え
        </button>
        <button
          className="plain"
          disabled={!first}
          onClick={() => change("last-frame", first)}
        >
          <Infinity />
          ループ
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
                  <small>{path ? basename(path) : "画像を選択"}</small>
                </span>
                {!path && <Plus />}
              </button>
              {path && (
                <button
                  className="remove"
                  title="画像を外す"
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
              開始・終了フレームも指定{" "}
              {frames.some((f) => v[f.key]) && "（指定あり）"}
            </summary>
            <Keyframes {...props} />
          </details>
        </>
      ) : (
        <Keyframes {...props} />
      )}
      <h3>
        <TextCursorInput />
        プロンプト
        <span className="spacer" />
        {ref && !v.prompt && (
          <button className="plain" onClick={() => insert(refTemplate)}>
            6項目のひな形
          </button>
        )}
        <small>{v.prompt?.length || 0} 文字</small>
      </h3>
      <textarea
        ref={prompt}
        className={ref ? "prompt ref-prompt" : "prompt"}
        aria-label="プロンプト"
        placeholder={
          ref
            ? "例: The subject in <Picture 1> follows the motion of <Video 1>…"
            : "被写体の動き、カメラワーク、環境音などを入力…"
        }
        value={v.prompt || ""}
        onChange={(e) => change("prompt", e.target.value)}
      />
      <PromptAssistant s={s} />
      <button className="plain neg" onClick={() => setNeg(!neg)}>
        <ChevronDown />
        ネガティブプロンプト {v["prompt-neg"] ? "•" : ""}
      </button>
      {neg && (
        <textarea
          placeholder="避けたい要素（CFG > 1 で有効）"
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
    <section className="viewer">
      {s.locked ? (
        <div className="progress">
          <MonitorPlay />
          <h2>
            {s.posting
              ? "送信中"
              : s.saving
                ? "保存中"
                : s.paused
                  ? "追跡を一時停止中"
                  : !s.ready
                    ? "再接続待ち"
                    : s.job?.status === "queued"
                      ? "キューで待機中"
                      : "生成中"}{" "}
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
                再試行
              </button>
            )}
            {!s.saving && s.active && (
              <button onClick={() => open("cancel")}>中止…</button>
            )}
          </div>
        </div>
      ) : chosen?.path ? (
        <video key={chosen.id} src={asset(chosen.path)} controls playsInline />
      ) : (
        <div className="landscape">
          <div className="legend">
            <Video />
            PREVIEW
          </div>
          <span>
            MiniMax H3 <i /> {s.mode}
          </span>
        </div>
      )}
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
          <svg width="32" height="26" viewBox="25 50 210 160">
            <path
              fill="currentColor"
              d="M30 58h44l42 88 42-88h46l-70 142H98z M189 148l-26 52h42l25-52z"
            />
          </svg>
          Volth3
        </div>
        <nav>
          <span>
            <Clapperboard />
            動画生成
          </span>
          <button onClick={() => open("history")}>
            <History />
            履歴
          </button>
        </nav>
        <span className="spacer" />
        {s.ready && s.health && (
          <span className="gpu" title={s.health.gpu}>
            <Cpu />
            VRAM 空き {(s.health.vram_free_mb / 1024).toFixed(1)} GB
          </span>
        )}
        <button
          className="status"
          onClick={() => open("server")}
          title={s.failure || s.server.url}
        >
          <i className={s.ready ? "live" : ""} />
          {s.ready
            ? "tela 接続済み"
            : s.failure
              ? "tela 未接続"
              : s.health
                ? "読込中"
                : "接続確認中"}
        </button>
        <button title="接続とモデル" onClick={() => open("server")}>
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
                別名で保存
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
