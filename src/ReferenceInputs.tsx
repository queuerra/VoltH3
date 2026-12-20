import {
  ArrowDown,
  ArrowUp,
  AudioLines,
  FolderOpen,
  ImagePlus,
  Layers,
  Video,
  X,
} from "lucide-react";
import { asset, pick, pickRefs } from "./api";
import { basename, lines } from "./request";
import {
  mediaKind,
  readRef,
  referenceInfo,
  writeRef,
  type MediaKind,
} from "./references";
import type { Studio } from "./useStudio";

export function ReferenceInputs({
  s,
  insert,
}: {
  s: Studio;
  insert: (tag: string) => void;
}) {
  const { v, change } = s;
  const list = lines(v.refs);
  const {
    kinds,
    videos,
    offset,
    labels: allLabels,
  } = referenceInfo(list, v.input_reference, v.remix, v.soundtracks);
  const labels = allLabels.slice(1);
  const save = (next: string[]) => change("refs", next.join("\n"));
  async function add(kind: MediaKind) {
    try {
      const paths = await pickRefs(kind);
      if (paths.length) save([...list, ...paths.map((p) => "@" + p)]);
    } catch (e) {
      s.error(String(e));
    }
  }
  return (
    <>
      <h3 className="ref-header">
        <Layers />
        References <small>{list.length}</small>
        <span className="spacer" />
        <button onClick={() => add("image")}>
          <ImagePlus />
          Image
        </button>
        <button onClick={() => add("video")}>
          <Video />
          Video
        </button>
        <button onClick={() => add("audio")}>
          <AudioLines />
          Audio
        </button>
      </h3>
      <p>
        Select one or more files. Click a tag to insert it into the prompt.
        Check tag numbers after reordering.
      </p>
      {v.remix && <p>The remix source is &lt;Video 1&gt;.</p>}
      {v.input_reference && (
        <p>First reference (input_reference): {basename(v.input_reference)}</p>
      )}
      <datalist id="imageSize">
        <option>match</option>
        <option>max</option>
        <option>0.92mp</option>
      </datalist>
      <datalist id="videoSize">
        <option>0.23mp</option>
        <option>0.5mp</option>
      </datalist>
      {list.map((line, i) => {
        const ref = readRef(line);
        const kind = mediaKind(ref.path);
        const src = ref.path.startsWith("@")
          ? asset(ref.path.slice(1))
          : undefined;
        const update = (part: Partial<typeof ref>) => {
          const next = list.slice();
          next[i] = writeRef({ ...ref, ...part });
          save(next);
        };
        const move = (j: number) => {
          const next = list.slice();
          [next[i], next[j]] = [next[j], next[i]];
          save(next);
        };
        const replace = async () => {
          try {
            const file = await pick(kind === "image" ? "image" : "media");
            if (!file) return;
            if (kind && mediaKind(file) !== kind)
              throw Error("Choose a file of the same media type.");
            update({ path: "@" + file });
          } catch (e) {
            s.error(String(e));
          }
        };
        return (
          <div className="reference" key={i}>
            <div className="row">
              {src && kind === "image" && (
                <img src={src} alt="Reference image" />
              )}
              {labels[i] && (
                <button className="tag" onClick={() => insert(labels[i])}>
                  {labels[i]}
                </button>
              )}
              <button
                className="plain ref-name"
                onClick={replace}
                title={`Select again: ${ref.path}`}
              >
                <FolderOpen />
                <span>{basename(ref.path.replace(/^@/, ""))}</span>
              </button>
              <button
                className="plain"
                title="Move up"
                disabled={!i}
                onClick={() => move(i - 1)}
              >
                <ArrowUp />
              </button>
              <button
                className="plain"
                title="Move down"
                disabled={i === list.length - 1}
                onClick={() => move(i + 1)}
              >
                <ArrowDown />
              </button>
              <button
                className="plain"
                title="Remove reference"
                onClick={() => save(list.filter((_, j) => i !== j))}
              >
                <X />
              </button>
            </div>
            {src && kind === "video" && (
              <video controls preload="metadata" src={src} />
            )}
            {src && kind === "audio" && (
              <audio controls preload="metadata" src={src} />
            )}
            {(kind === "image" || kind === "video") && (
              <div className="ref-options row">
                <label>
                  Size
                  <input
                    list={`${kind}Size`}
                    placeholder={kind === "video" ? "0.23mp" : "match"}
                    value={ref.size}
                    onChange={(e) => update({ size: e.target.value })}
                  />
                </label>
                <label>
                  Window
                  <input
                    placeholder="e.g. 0..2"
                    value={ref.window}
                    onChange={(e) => update({ window: e.target.value })}
                  />
                </label>
                <label title="Use only for prompt interpretation and skip VAE encoding">
                  <input
                    type="checkbox"
                    checked={ref.promptOnly}
                    onChange={(e) => update({ promptOnly: e.target.checked })}
                  />
                  Prompt only
                </label>
              </div>
            )}
          </div>
        );
      })}
      {videos > 0 && (
        <>
          <p>
            Video soundtracks get &lt;Audio N&gt; tags first, followed by
            standalone audio clips. To replace a soundtrack, use its tag number.
          </p>
          {kinds.includes("audio") && (
            <label className="soundtracks">
              Video soundtracks before standalone audio
              <input
                type="number"
                min="0"
                max={videos}
                value={offset}
                onChange={(e) => change("soundtracks", e.target.value)}
              />
              <small>Adjusts tag numbers only</small>
            </label>
          )}
        </>
      )}
    </>
  );
}
