import { useId, useState } from "react";
import { FolderOpen, Dices, ChevronDown, Search, X } from "lucide-react";
import { pick } from "./api";
import { type Values, type Field, type Group } from "./parameters";
import { lines } from "./request";
export type Bind = {
  v: Values;
  change: (k: string, value: string) => void;
  error: (msg: string) => void;
};
export function Control({ field, v, change, error }: Bind & { field: Field }) {
  const { key, label, kind, many, choices } = field;
  const id = useId(),
    value = v[key] || "",
    set = (s: string) => change(key, s);
  const browse = async () => {
    try {
      const path = await pick(kind);
      if (!path) return;
      const next = kind === "media" || kind === "image" ? "@" + path : path;
      set(many ? [...lines(value), next].join("\n") : next);
    } catch (e) {
      error(String(e));
    }
  };
  const props = {
    id,
    value,
    placeholder: field.hint || "Default",
    title: value || field.hint,
    onChange: (
      e: React.ChangeEvent<
        HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
      >,
    ) => set(e.target.value),
  };
  const options = kind === "flag" ? ["on", "off"] : choices;
  const input =
    kind === "flag" || kind === "select" ? (
      <select {...props}>
        <option value="">Default</option>
        {options?.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
    ) : many || kind === "area" ? (
      <textarea
        rows={Math.min(5, Math.max(2, lines(value).length + 1))}
        {...props}
      />
    ) : (
      <input
        type={kind === "number" ? "number" : "text"}
        step="any"
        list={choices ? id + "choices" : undefined}
        {...props}
      />
    );
  return (
    <div
      className={
        "field " +
        (["model", "media", "folder", "area", "file", "image"].includes(kind)
          ? "wide"
          : "")
      }
    >
      <label htmlFor={id} title={key}>
        {label}
        {label.toLowerCase() !== key && <small>{key}</small>}
      </label>
      <div className="row">
        {input}
        {choices && kind === "text" && (
          <datalist id={id + "choices"}>
            {choices.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        )}
        {["media", "model", "folder", "file", "image"].includes(kind) && (
          <button title={many ? "Add files" : "Browse"} onClick={browse}>
            <FolderOpen />
          </button>
        )}
        {key === "seed" && (
          <button
            title="Randomize seed"
            onClick={() =>
              set(String(crypto.getRandomValues(new Uint32Array(1))[0] || 1))
            }
          >
            <Dices />
          </button>
        )}
      </div>
    </div>
  );
}
export function Sections({
  groups,
  openFirst = false,
  ...bind
}: Bind & { groups: Group[]; openFirst?: boolean }) {
  const [query, setQuery] = useState("");
  const filter = query.trim().toLowerCase().replace(/^--/, "");
  const match = (g: Group) =>
    g.fields.filter((f) =>
      (g.title + f.label + f.key).toLowerCase().includes(filter),
    );
  return (
    <div className="sections">
      <div className="search row">
        <Search />
        <input
          aria-label="Search advanced settings"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search settings, e.g. LoRA or Spark…"
        />
        {query && (
          <button onClick={() => setQuery("")}>
            <X />
          </button>
        )}
      </div>
      {!groups.some((g) => match(g).length) && <p>No matching settings.</p>}
      {groups.map((g, i) => {
        const fields = match(g);
        const count = g.fields.filter((f) => bind.v[f.key]?.trim()).length;
        return (
          !!fields.length && (
            <details
              key={g.title + !!filter}
              open={!!filter || (openFirst && i === 0)}
            >
              <summary>
                <ChevronDown />
                {g.title}
                {count > 0 && <b>{count}</b>}
              </summary>
              {g.fields.some((f) => f.many) && <p>Enter one item per line.</p>}
              {g.fields.some((f) => f.kind === "media") && (
                <p>
                  Files selected with @ are uploaded. Server paths require
                  --allow-local-paths.
                </p>
              )}
              {g.fields.some((f) => f.key === "refs") && (
                <p>
                  Use @path|size|window|prompt for each reference, e.g.
                  @image.png|1mp|0..1.
                </p>
              )}
              <div className="grid">
                {fields.map((f) => (
                  <Control key={f.key} field={f} {...bind} />
                ))}
              </div>
            </details>
          )
        );
      })}
    </div>
  );
}
