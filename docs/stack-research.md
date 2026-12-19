# Volth3：tela GUI のスタック調査

2026-12-19 · 対象：[sfumato-ai/tela v0.5.25](https://github.com/sfumato-ai/tela/releases/tag/v0.5.25)（12月18日公開）。公式文書と同タグのサーバー実装を照合。推論の実機テストやGUIの性能比較は未実施。

## 結論と前提

Windows 11 で手元の `tela serve` を使い、画像・動画を指定フォルダーに自動保存して履歴から見返すなら **Tauri 2 + React + TypeScript + Vite** を推奨。別PCやスマホのブラウザからの利用が主目的なら **React + TypeScript + Vite のWeb版** を選ぶ。どちらも推論はHTTP越しに既存のtelaへ任せる。Pythonや独自の推論サーバーは不要。

| 候補 | 向くケース | 今回の判断材料 |
|---|---|---|
| Tauri 2 + React | Windowsでの自動保存・履歴・将来の起動管理 | WebView2を利用。Rust側で認証とファイル処理を完結できる。Rustのビルド環境が必要。 |
| Web SPA | APIの試作、複数端末での利用 | 最小構成。ブラウザのフォルダー権限や認証付きメディア取得に配慮が必要。開発時はVite proxy、本番は同一オリジンのプロキシまたはtelaの `--cors-origin`。 |
| Electron + React | デスクトップ機能をTypeScriptに統一したい | メインプロセスでHTTP・保存を担当できる。ChromiumとNode.jsの同梱・更新が必要。 |
| C# + WPF | Windows専用で.NETを優先 | HttpClient・ファイル操作が素直。ブラウザ版へ画面を転用しにくい。 |

## 推奨構成

- **UI**：React + TypeScript + Vite、pnpm。設定フォーム、生成待ち一覧、プレビューを分離。まずはReactのローカル状態で十分。通信は `TelaClient` インターフェースに集約し、UIをTauri固有の処理から切り離す。
- **通信・保存**：Tauriコマンド → Rust（reqwest + serde）→ `http://127.0.0.1:8765`。tela独自の `/health`、`/free`、オプション、ジョブ管理があるためOpenAI SDKは必須ではない。認証時はRust側でBearerヘッダーを付け、キーを履歴やフロントの永続ストレージに残さない。
- **メディア**：Rustで一時ファイルにストリーム保存し、完了後にリネーム。UIにはパスとメタデータのみ渡し、出力先に限定した `assetProtocol` と `convertFileSrc` で表示。動画の再生・シークはWebView2で検証する。初期は生成条件を隣接JSONで管理し、検索が必要になったらSQLiteを検討。
- **運用**：初版は起動済みの `tela serve` に接続。自動起動やバイナリ同梱は後回し。tela本体はBUSL-1.1で、商用利用・ホスト提供には条件がある。モデルの利用条件は別。

## APIから決まる画面の挙動

| 操作 | APIと設計 |
|---|---|
| 接続 | `GET /health` の `ready`・GPU・空きVRAMを表示。起動中もHTTP 200になり得る。認証は `GET /v1/models` で別に確認。 |
| 画像 | `POST /v1/images/generations` は同期。進捗率を推測せず、経過時間を表示。`response_format: "url"` で返る `/v1/images/{id}/content` を同じ接続先から即保存。編集は `/v1/images/edits` へmultipart送信。 |
| 動画 | `POST /v1/videos` → 202とID。IDを保存し `GET /v1/videos/{id}` を約1秒間隔で確認。再接続時はIDから再開し、同じ生成を再投稿しない。必要なら `/events` のSSEへ移行。SSEは進捗・完了・失敗の通知でありプレビュー映像ではない。 |
| 保存 | 完了後に `GET /v1/videos/{id}/content` からMP4を即保存。完了ジョブの既定TTLは3,600秒。キューや容量制限で早く消える場合もあり、サーバーを恒久ギャラリーにしない。 |
| 中止 | `DELETE /v1/videos/{id}` は成果物も削除する。実行中の中止は実装ではバックエンド依存で409もあり得る。監視の停止とジョブ削除は別操作にする。 |
| GPU | GPU処理は直列。初版は1件ずつ投入。アイドル時に `POST /free` でプロセスを落とさずVRAMを解放。 |

## 初回の検証順

1. 接続・モデル一覧・認証失敗・起動待ちを確認。ローカルの既定ポートは調査時に応答なし。`tela` はPATHから見つからず、実際の起動場所とポートは要確認。
2. 画像1枚の生成 → 自動保存 → 再起動後の履歴表示。再現用にはGUI側で非ゼロのseedを決めて送信・記録する。画像のseed 0はサーバーでランダム化され、通常の応答には実際のseedが含まれない。
3. 短い動画で進捗・接続復旧・保存・再生を確認。参照画像、マスク、LoRA、詳細設定はその後。

環境：RTX 3060 Ti 8 GiB、Node.js 22.13.0、pnpm 10、WebView2、VS C++ Build Tools 2022あり。Rust 1.85.0に対し、調査時の `tauri` クレート2.13.1はRust 1.92以上を要求。採用時はツールチェーンを更新して依存解決を確認する。今回は環境変更なし。

## 一次資料

- tela：[サーバー仕様と既定値](https://github.com/sfumato-ai/tela/blob/v0.5.25/docs/cli.md#persistent-server--tela-serve) · [リクエスト例](https://github.com/sfumato-ai/tela/blob/v0.5.25/skills/tela/tasks/serve.md) · [ルーティングと画像応答](https://github.com/sfumato-ai/tela/blob/v0.5.25/native/apps/tela/serve/routes.cpp) · [動画ジョブとSSE](https://github.com/sfumato-ai/tela/blob/v0.5.25/native/apps/tela/serve/jobs.cpp) · [ライセンス](https://github.com/sfumato-ai/tela/blob/v0.5.25/LICENSE)
- Tauri：[Windows要件](https://v2.tauri.app/start/prerequisites/) · [Rustバージョン要件](https://index.crates.io/ta/ur/tauri) · [ローカルファイル表示](https://v2.tauri.app/reference/javascript/api/namespacecore/#convertfilesrc) · [外部バイナリ](https://v2.tauri.app/develop/sidecar/)
- Vite：[開発用プロキシ](https://vite.dev/config/server-options.html#server-proxy)
