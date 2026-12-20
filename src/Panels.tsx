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
        {copied ? "Copied" : "Copy"}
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
        <h2>Generation settings</h2>
        <button className="plain" onClick={() => open("request")}>
          JSON
        </button>
        <button
          className="plain"
          title="Reset generation settings"
          onClick={() => open("reset")}
        >
          <RotateCcw />
        </button>
      </div>
      <div className="params scroll">
        <div className="modes row" role="group" aria-label="Generation mode">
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
            aria-label="Server models"
            value={list.find((m) => isActive(m.id))?.id || ""}
            onChange={(e) => s.change("model", e.target.value)}
          >
            <option value="">
              {s.ready ? "Select a server model" : "Connect to load models"}
            </option>
            {list.map((m) => (
              <option key={m.id}>{m.id}</option>
            ))}
          </select>
          <button title="Refresh models" onClick={() => s.connect(s.server)}>
            <RefreshCw />
          </button>
        </div>
        {current && s.ready && !list.some((m) => isActive(m.id)) && (
          <p className="warn">No matching model on the server.</p>
        )}
        <p>
          Only the model filename is sent.{" "}
          <button className="link" onClick={() => open("server")}>
            Model paths
          </button>
        </p>
        {!current && (
          <p className="warn">
            Check that the server default supports {s.mode}.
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
            This preset requires the specified LoRA. Use :branch for INT4 or
            NVFP4.
          </p>
        )}
        {s.mode === "Ref2VA" && (
          <p>
            Leave duration blank to match the first video. By default, a single
            audio source is reused and multiple sources generate new audio. For
            silent videos, choose generate or none.
          </p>
        )}
        {s.v.knots && (
          <p>
            The sigma schedule takes priority. Changing Steps clears the
            schedule.
          </p>
        )}
        <div className="grid">
          {basics.map((field) => (
            <Control key={field.key} field={field} {...bind} />
          ))}
        </div>
        <p>
          24 fps ·{" "}
          {count
            ? `${count} frames · ${(count / 24).toFixed(2)} s`
            : "Auto duration"}
          {count ? " · Rounded up to 17k + 5" : ""}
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
            ? "Generating prompt"
            : s.locked
              ? "Processing"
              : s.ready
                ? "Generate video"
                : "Connect to tela"}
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
        External server
      </h3>
      <p>
        Connect to a running tela server. Start the server and download models
        separately.
      </p>
      <label>
        API base URL
        <input
          type="url"
          disabled={!!s.active}
          value={draft.url}
          onChange={(e) => set({ url: e.target.value, key: "" })}
        />
      </label>
      <label>
        API key (optional, never saved)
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
          Test connection
        </button>
        <button
          disabled={!s.ready || s.locked}
          onClick={() =>
            api(s.server, "free")
              .then(() => show("VRAM released"))
              .catch((e) => show(String(e)))
          }
        >
          Free VRAM
        </button>
      </div>
      <p className={s.failure ? "warn" : ""}>
        {info ||
          s.failure ||
          (s.ready
            ? `Connected · tela ${s.health?.version} · ${s.health?.gpu} · Models: ${s.models.length}`
            : s.health
              ? "Loading model"
              : "Checking connection…")}
      </p>
      <h3>
        <MonitorCog />
        External launch settings
      </h3>
      <p>
        Model paths, VAE, quantization and VRAM limits are set at startup.
        Select your downloaded files and run the command below in a separate
        PowerShell window. Restart tela to apply changes.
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
  server: "Connection and models",
  history: "Generation history",
  request: "Request preview",
  reset: "Reset settings",
  cancel: "Cancel job",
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
          <button onClick={close} title="Close">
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
                VoltH3 replaces each $upload with a data URI before sending.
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
              <p>
                This clears the inputs and resets all generation settings except
                the model.
              </p>
              <button
                onClick={() => {
                  s.setV(defaults(s.mode, s.v.model));
                  close();
                }}
              >
                Reset settings
              </button>
            </>
          )}
          {page === "cancel" && (
            <>
              <p>
                Canceling deletes the job and its files from the server. To
                leave the job running, stop tracking it instead.
              </p>
              <div className="row">
                <button
                  disabled={!s.ready}
                  onClick={() => {
                    void s.stop(true);
                    close();
                  }}
                >
                  Cancel and delete
                </button>
                <button
                  onClick={() => {
                    void s.stop(false);
                    close();
                  }}
                >
                  Stop tracking
                </button>
              </div>
            </>
          )}
          {page === "history" && (
            <>
              {!s.history.length && (
                <p>Saved videos will appear here after generation.</p>
              )}
              {s.history.map((item) => (
                <div className="entry" key={item.id}>
                  <h3>
                    <History />
                    <span className="tag">{modeOf(item.config)}</span>
                    {new Date(item.date).toLocaleString("en-US")}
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
                      Play
                    </button>
                    <button
                      onClick={() => {
                        s.restore(item.config);
                        close();
                      }}
                    >
                      Restore settings
                    </button>
                    <button
                      onClick={() =>
                        exportVideo(item.id).catch((e) => s.error(String(e)))
                      }
                    >
                      <Download />
                      Save as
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
