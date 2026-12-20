import { invoke, convertFileSrc } from "@tauri-apps/api/core";
export type Server = { url: string; key: string };
export type Health = {
  ready: boolean;
  version: string;
  gpu: string;
  vram_free_mb: number;
  vram_total_mb: number;
};
export type Job = {
  id: string;
  status: "queued" | "in_progress" | "completed" | "failed";
  progress: number;
  elapsed_s?: number;
  error?: { message: string };
};
export function api<T>(
  server: Server,
  op: string,
  id?: string,
  body?: unknown,
) {
  return invoke<T>("api", { server, op, id, body });
}
export const pick = (kind: string) => invoke<string | null>("pick", { kind });
export const exportVideo = (id: string) => invoke("export_video", { id });
export const asset = (path: string) => convertFileSrc(path);
export const pickRefs = (kind: string) =>
  invoke<string[]>("pick_refs", { kind });
