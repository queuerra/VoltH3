import { useEffect, useState } from "react";
import { api, type Server, type Job, type Health } from "./api";
import { type Model, request } from "./request";
import { initial, type Values } from "./parameters";
import {
  checkpointMode,
  defaults,
  matchingModel,
  modeOf,
  selectWorkflow,
  type Mode,
} from "./workflow";
export type RecordItem = {
  id: string;
  url: string;
  config: Values;
  date: number;
  path?: string;
  elapsedSeconds?: number;
};
function useSaved<T>(
  key: string,
  fallback: T,
): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [v, set] = useState<T>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback;
    } catch {
      return fallback;
    }
  });
  useEffect(() => {
    localStorage.setItem(key, JSON.stringify(v));
  }, [key, v]);
  return [v, set];
}
export function useStudio() {
  const [url, setUrl] = useSaved("server", "http://127.0.0.1:8765");
  const [key, setKey] = useState("");
  const [v, setV] = useSaved<Values>("config", initial);
  const [other, setOther] = useSaved<Values | null>("alternateConfig", null);
  const mode = modeOf(v);
  const [launch, setLaunch] = useSaved<Values>("startup", {});
  const [history, setHistory] = useSaved<RecordItem[]>("history", []);
  const [active, setActive] = useSaved<RecordItem | null>("job", null);
  const [selected, setSelected] = useState<RecordItem | undefined>(history[0]);
  const [health, setHealth] = useState<Health>();
  const [models, setModels] = useState<Model[]>([]);
  const [failure, setFailure] = useState("");
  const [notice, error] = useState("");
  const [job, progress] = useState<Job>();
  const [prompting, setPrompting] = useState(false);
  const [posting, setPosting] = useState(false);
  const [paused, pause] = useState(false);
  const [refresh, reload] = useState(0);
  const [saving, setSaving] = useState(false);
  const server = { url, key };
  function connect(s: Server) {
    setUrl(s.url.trim());
    setKey(s.key);
    reload((r) => r + 1);
    setHealth(undefined);
    setModels([]);
    setFailure("");
    pause(false);
    error("");
  }
  useEffect(() => {
    let stopped = false,
      timer: number,
      loaded = false;
    async function check() {
      try {
        const h = await api<Health>({ url, key }, "health");
        if (stopped) return;
        if (h.ready && !loaded) {
          const list = await api<{ data: Model[] }>({ url, key }, "models");
          if (stopped) return;
          if (!Array.isArray(list.data))
            throw Error("Could not load the model list.");
          setModels(list.data);
          const active = list.data.find((m) => m.source === "active");
          if (active && checkpointMode(active.id) === "Ref2VA") {
            setV((prev) =>
              prev === initial ? defaults("Ref2VA", active.id) : prev,
            );
          }
          loaded = true;
        }
        if (!h.ready) loaded = false;
        setHealth(h);
        setFailure("");
      } catch (e) {
        if (stopped) return;
        setFailure(String(e));
        loaded = false;
      }
      timer = window.setTimeout(check, loaded ? 10000 : 4000);
    }
    void check();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [url, key, refresh]);
  const ready = !!health?.ready && !failure;
  const locked = !!active || posting;
  function restore(next: Values) {
    if (modeOf(next) !== mode) setOther(v);
    setV(next);
    setLaunch((old) => ({ ...old, checkpoint: next.model || "" }));
  }
  function switchMode(target: Mode) {
    if (target === mode) return;
    const model =
      other && modeOf(other) === target
        ? other.model
        : matchingModel(target, models);
    restore(selectWorkflow(v, other, target, model || ""));
  }
  function change(k: string, x: string) {
    if (k === "model") {
      restore(selectWorkflow(v, other, checkpointMode(x) ?? mode, x));
      return;
    }
    setV((prev) => {
      const next = { ...prev, [k]: x };
      if (x) {
        if (k === "steps") next.knots = "";
        if (k === "knots") next.steps = String(x.split(",").length - 1);
        if (k === "frames") next.seconds = "";
        if (k === "seconds") next.frames = "";
        if (k === "size" || k === "megapixels") {
          next.width = next.height = "";
          next[k === "size" ? "megapixels" : "size"] = "";
        }
        if (k === "width" || k === "height") next.size = next.megapixels = "";
      }
      return next;
    });
  }
  async function generate() {
    if (locked || prompting || !ready) return;
    error("");
    setPosting(true);
    try {
      const body = request(v, models);
      const result = await api<Job>(
        server,
        v.remix ? "remix" : "create",
        v.remix,
        body,
      );
      if (!result.id) throw Error("The server returned no job ID.");
      progress(result);
      pause(false);
      setActive({ id: result.id, url, date: Date.now(), config: v });
    } catch (e) {
      error(String(e));
    } finally {
      setPosting(false);
    }
  }
  useEffect(() => {
    if (!active || paused || active.url !== url || !ready) {
      setSaving(false);
      return;
    }
    let stopped = false,
      timer: number;
    async function poll(item: RecordItem) {
      try {
        const j = await api<Job>({ url, key }, "status", item.id);
        if (stopped) return;
        progress(j);
        if (j.status === "failed") {
          error(j.error?.message || "Video generation failed.");
          setActive(null);
          return;
        }
        if (j.status === "completed") {
          setSaving(true);
          const path = await api<string>({ url, key }, "download", item.id);
          if (stopped) return;
          const done = { ...item, path, elapsedSeconds: j.elapsed_s };
          setSelected(done);
          setHistory((list) =>
            [done, ...list.filter((x) => x.id !== item.id)].slice(0, 100),
          );
          setActive(null);
          setSaving(false);
          return;
        }
        timer = window.setTimeout(() => poll(item), 1000);
      } catch (e) {
        if (!stopped) {
          pause(true);
          setSaving(false);
          error(String(e));
        }
      }
    }
    void poll(active);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [active, paused, url, key, ready]);
  async function stop(remove: boolean) {
    if (!active || saving) return;
    if (remove) {
      try {
        await api(server, "cancel", active.id);
      } catch (e) {
        error(String(e));
        return;
      }
    }
    setActive(null);
    pause(false);
    error("");
  }
  return {
    v,
    mode,
    switchMode,
    restore,
    change,
    setV,
    launch,
    setLaunch,
    server,
    connect,
    health,
    models,
    failure,
    notice,
    error,
    job,
    active,
    prompting,
    setPrompting,
    posting,
    paused,
    pause,
    saving,
    ready,
    locked,
    generate,
    stop,
    history,
    selected,
    setSelected,
  };
}
export type Studio = ReturnType<typeof useStudio>;
