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
  referenceLabels,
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
  const kinds = [
    mediaKind(v.input_reference || ""),
    ...list.map((line) => mediaKind(readRef(line).path)),
  ];
  const videos = kinds.filter((k) => k === "video").length + (v.remix ? 1 : 0);
  const offset = Math.max(
    0,
    Math.min(videos, Math.floor(Number(v.soundtracks) || 0)),
  );
  const labels = referenceLabels(list, v.input_reference, v.remix, offset);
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
        参照素材 <small>{list.length} 件</small>
        <span className="spacer" />
        <button onClick={() => add("image")}>
          <ImagePlus />
          画像
        </button>
        <button onClick={() => add("video")}>
          <Video />
          動画
        </button>
        <button onClick={() => add("audio")}>
          <AudioLines />
          音声
        </button>
      </h3>
      <p>
        複数選択可。タグを押すとプロンプトに挿入します。並べ替えた後は文中の番号も確認してください。
      </p>
      {v.remix && <p>Remix 元は &lt;Video 1&gt; です。</p>}
      {v.input_reference && (
        <p>先頭に入力参照（input_reference）: {basename(v.input_reference)}</p>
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
              throw Error("同じ種類の素材を選択してください。");
            update({ path: "@" + file });
          } catch (e) {
            s.error(String(e));
          }
        };
        return (
          <div className="reference" key={i}>
            <div className="row">
              {src && kind === "image" && <img src={src} alt="参照画像" />}
              {labels[i] && (
                <button className="tag" onClick={() => insert(labels[i])}>
                  {labels[i]}
                </button>
              )}
              <button
                className="plain ref-name"
                onClick={replace}
                title={`再選択: ${ref.path}`}
              >
                <FolderOpen />
                <span>{basename(ref.path.replace(/^@/, ""))}</span>
              </button>
              <button
                className="plain"
                title="上へ"
                disabled={!i}
                onClick={() => move(i - 1)}
              >
                <ArrowUp />
              </button>
              <button
                className="plain"
                title="下へ"
                disabled={i === list.length - 1}
                onClick={() => move(i + 1)}
              >
                <ArrowDown />
              </button>
              <button
                className="plain"
                title="参照を外す"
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
                  サイズ
                  <input
                    list={`${kind}Size`}
                    placeholder={kind === "video" ? "0.23mp" : "match"}
                    value={ref.size}
                    onChange={(e) => update({ size: e.target.value })}
                  />
                </label>
                <label>
                  窓
                  <input
                    placeholder="例: 0..2"
                    value={ref.window}
                    onChange={(e) => update({ window: e.target.value })}
                  />
                </label>
                <label title="VAE には渡さず、プロンプトの解釈にだけ使用">
                  <input
                    type="checkbox"
                    checked={ref.promptOnly}
                    onChange={(e) => update({ promptOnly: e.target.checked })}
                  />
                  プロンプト専用
                </label>
              </div>
            )}
          </div>
        );
      })}
      {videos > 0 && (
        <>
          <p>
            音声付き動画には順に &lt;Audio N&gt;
            が付き、単独音声はその続きです。動画の音声を差し替える場合は同じ番号を使います。
          </p>
          {kinds.includes("audio") && (
            <label className="soundtracks">
              単独音声より前の動画音声数
              <input
                type="number"
                min="0"
                max={videos}
                value={offset}
                onChange={(e) => change("soundtracks", e.target.value)}
              />
              <small>タグの番号だけを補正</small>
            </label>
          )}
        </>
      )}
    </>
  );
}
