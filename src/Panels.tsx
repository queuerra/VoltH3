import { GenerationTime } from "./GenerationTime";
import { useState } from "react";
import {
  Check,
  Copy,
  Download,
  History,
  MonitorCog,
  RefreshCw,
  RotateCcw,
  Server,
  SlidersHorizontal,
  X,
  Zap,
  ArrowRight,
} from "lucide-react";
import { api, exportVideo } from "./api";
import { Sections, Control } from "./Fields";
import { type Studio } from "./useStudio";
import { basics, groups, launchGroups, modelField } from "./parameters";
import { defaults, modeOf, presets, presetFor } from "./workflow";
import { basename, command, payload, request, roundedFrames } from "./request";
export type Props = { s: Studio; open: (page: string) => void };
function display(fn: () => string) {
  try {
    return fn();
  } catch (e) {
    return String(e);
  }
}
function CopyText({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="copy">
      <pre>{text}</pre>
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
          } catch {
            setCopied(false);
          }
        }}
      >
        {copied ? <Check /> : <Copy />}
        {copied ? "コピー済み" : "コピー"}
      </button>
    </div>
  );
}
export function Settings({ s, open }: Props) {
  const bind = { v: s.v, change: s.change, error: s.error };
  const count = roundedFrames(s.v);
  const list = s.models.filter(
    (m) => !m.capabilities || m.capabilities.video || m.source === "active",
  );
  const current = basename(s.v.model || "");
  const isActive = (name: string) =>
    name === current || name === current + ".safetensors";
  return (
    <aside>
      <div className="bar">
        <SlidersHorizontal />
        <h2>生成設定</h2>
        <button className="plain" onClick={() => open("request")}>
          JSON
        </button>
        <button
          className="plain"
          title="生成設定をリセット"
          onClick={() => open("reset")}
        >
          <RotateCcw />
        </button>
      </div>
      <div className="params scroll">
        <div className="modes row" role="group" aria-label="生成モード">
          {(["FL2VA", "Ref2VA"] as const).map((mode) => (
            <button
              key={mode}
              aria-pressed={s.mode === mode}
              onClick={() => s.switchMode(mode)}
            >
              {mode}
            </button>
          ))}
        </div>
        <Control field={modelField} {...bind} />
        <div className="row models">
          <select
            aria-label="サーバーのモデル一覧"
            value={list.find((m) => isActive(m.id))?.id || ""}
            onChange={(e) => s.change("model", e.target.value)}
          >
            <option value="">
              {s.ready ? "サーバーのモデルを選択" : "未接続・モデル一覧なし"}
            </option>
            {list.map((m) => (
              <option key={m.id}>{m.id}</option>
            ))}
          </select>
          <button title="一覧を再取得" onClick={() => s.connect(s.server)}>
            <RefreshCw />
          </button>
        </div>
        {current && s.ready && !list.some((m) => isActive(m.id)) && (
          <p className="warn">サーバーに同名モデルがありません。</p>
        )}
        <p>
          選択したモデルのファイル名だけを送信します。
          <button className="link" onClick={() => open("server")}>
            パス設定
          </button>
        </p>
        {!current && (
          <p className="warn">
            サーバー既定のモデルが {s.mode} か確認してください。
          </p>
        )}
        <div className="presets row">
          {Object.entries(presets[s.mode]).map(([name, preset]) => (
            <button
              key={name}
              title={preset.lora}
              onClick={() => s.setV({ ...s.v, ...presetFor(preset, current) })}
            >
              {name !== "Base" && <Zap />}
              {name} · {preset.steps}
            </button>
          ))}
        </div>
        {s.v.lora && s.v.lora !== "none" && (
          <p>
            指定の LoRA が必要です。INT4 / NVFP4 では :branch
            を使用してください。
          </p>
        )}
        {s.mode === "Ref2VA" && (
          <p>
            長さを空欄にすると先頭動画に合わせます。音声は既定で単一の音源を再利用、複数なら生成。無音動画は
            generate（生成）か none（無音）を指定してください。
          </p>
        )}
        {s.v.knots && (
          <p>
            シグマ列を優先します。ステップ数を変更するとシグマ列を解除します。
          </p>
        )}
        <div className="grid">
          {basics.map((field) => (
            <Control key={field.key} field={field} {...bind} />
          ))}
        </div>
        <p>
          24 fps　/　
          {count
            ? `${count} フレーム · 約 ${(count / 24).toFixed(2)} 秒`
            : "長さ自動"}
          {count ? "　/　17k + 5 に切り上げ" : ""}
        </p>
        <Sections groups={groups} {...bind} />
      </div>
      <footer>
        <button
          className="accent generate"
          onClick={() => (s.ready ? s.generate() : open("server"))}
          disabled={s.locked || s.prompting}
        >
          <Zap />
          {s.prompting
            ? "プロンプト生成中"
            : s.locked
              ? "処理中"
              : s.ready
                ? "動画を生成"
                : "tela に接続"}
          <ArrowRight />
        </button>
      </footer>
    </aside>
  );
}
export function Connection({ s }: Props) {
  const [draft, set] = useState(s.server);
  const [info, show] = useState("");
  return (
    <>
      <h3>
        <Server />
        外部サーバー
      </h3>
      <p>
        起動済みの tela serve
        に接続します。モデルの取得やサーバーの起動は行いません。
      </p>
      <label>
        API ベース URL
        <input
          type="url"
          disabled={!!s.active}
          value={draft.url}
          onChange={(e) => set({ url: e.target.value, key: "" })}
        />
      </label>
      <label>
        API キー（任意・保存しません）
        <input
          type="password"
          autoComplete="off"
          value={draft.key}
          onChange={(e) => set({ ...draft, key: e.target.value })}
        />
      </label>
      <div className="row">
        <button
          className="accent"
          onClick={() => {
            s.connect(draft);
            show("");
          }}
        >
          接続を確認
        </button>
        <button
          disabled={!s.ready || s.locked}
          onClick={() =>
            api(s.server, "free")
              .then(() => show("VRAM を解放しました"))
              .catch((e) => show(String(e)))
          }
        >
          VRAM を解放
        </button>
      </div>
      <p className={s.failure ? "warn" : ""}>
        {info ||
          s.failure ||
          (s.ready
            ? `接続済み · tela ${s.health?.version} · ${s.health?.gpu} · モデル ${s.models.length} 件`
            : s.health
              ? "モデル読込中"
              : "接続を確認中…")}
      </p>
      <h3>
        <MonitorCog />
        外部起動用の設定
      </h3>
      <p>
        HTTP ではモデルの絶対パス、VAE、量子化、VRAM
        上限は変更できません。ダウンロード済みのファイルを指定し、下のコマンドを別の
        PowerShell
        で実行してください。既に起動済みの場合は必要に応じて手動で再起動します。
      </p>
      <Sections
        groups={launchGroups}
        openFirst
        v={s.launch}
        error={show}
        change={(k, v) => {
          if (k === "checkpoint") s.change("model", v);
          else s.setLaunch({ ...s.launch, [k]: v });
        }}
      />
      <h3>PowerShell</h3>
      <CopyText text={display(() => command(s.launch))} />
    </>
  );
}
const titles: Record<string, string> = {
  server: "接続とモデル",
  history: "生成履歴",
  request: "送信内容",
  reset: "設定のリセット",
  cancel: "ジョブを中止",
};
export function Modal({ s, open, page }: Props & { page: string }) {
  if (!page) return null;
  const close = () => open("");
  return (
    <div
      className="shade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section role="dialog" aria-modal className="modal">
        <div className="bar">
          <h2>{titles[page]}</h2>
          <button onClick={close} title="閉じる">
            <X />
          </button>
        </div>
        <div className="inside scroll">
          {page === "server" && <Connection s={s} open={open} />}
          {page === "request" && (
            <>
              <p>
                POST{" "}
                {s.v.remix ? `/v1/videos/${s.v.remix}/remix` : "/v1/videos"} ·
                $upload は送信時にデータ URI に置き換わります。
              </p>
              <CopyText
                text={display(() =>
                  JSON.stringify(
                    s.ready ? request(s.v, s.models) : payload(s.v),
                    null,
                    2,
                  ),
                )}
              />
            </>
          )}
          {page === "reset" && (
            <>
              <p>モデル以外の生成設定と入力素材をリセットします。</p>
              <button
                onClick={() => {
                  s.setV(defaults(s.mode, s.v.model));
                  close();
                }}
              >
                リセットする
              </button>
            </>
          )}
          {page === "cancel" && (
            <>
              <p>
                サーバーのジョブと一時ファイルが削除されます。中止せず追跡だけ終了することもできます。
              </p>
              <div className="row">
                <button
                  disabled={!s.ready}
                  onClick={() => {
                    void s.stop(true);
                    close();
                  }}
                >
                  削除して中止
                </button>
                <button
                  onClick={() => {
                    void s.stop(false);
                    close();
                  }}
                >
                  追跡のみ終了
                </button>
              </div>
            </>
          )}
          {page === "history" && (
            <>
              {!s.history.length && (
                <p>生成が完了すると、ここに保存した動画が表示されます。</p>
              )}
              {s.history.map((item) => (
                <div className="entry" key={item.id}>
                  <h3>
                    <History />
                    <span className="tag">{modeOf(item.config)}</span>
                    {new Date(item.date).toLocaleString()}
                    <GenerationTime seconds={item.elapsedSeconds} />
                  </h3>
                  <p>{item.config.prompt}</p>
                  <code>{item.path}</code>
                  <div className="row">
                    <button
                      onClick={() => {
                        s.setSelected(item);
                        close();
                      }}
                    >
                      再生
                    </button>
                    <button
                      onClick={() => {
                        s.restore(item.config);
                        close();
                      }}
                    >
                      設定を復元
                    </button>
                    <button
                      onClick={() =>
                        exportVideo(item.id).catch((e) => s.error(String(e)))
                      }
                    >
                      <Download />
                      別名で保存
                    </button>
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
