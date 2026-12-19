# Volth3

MiniMax H3 FL2VA 用の Windows デスクトップクライアント。Tauri 2 / Rust / React / TypeScript。対象は [sfumato-ai/tela v0.5.25](https://github.com/sfumato-ai/tela/releases/tag/v0.5.25) の動画 API です。**tela の起動・停止やモデルのダウンロードは行いません。**

## 使い始める

1. `src-tauri/target/release/volth3.exe` を開きます（ビルド済みの場合）。Windows では WebView2 Runtime が必要です。
2. 右上の設定ボタン →「外部起動用の設定」→「モデルの場所」で、ダウンロードした FL2VA のチェックポイント、必要に応じてテキストエンコーダー、動画・音声 VAE、モデルルートを指定します。すでに目的のモデルで起動している場合はこの設定は不要です。
3. 下部に表示される PowerShell コマンドをコピーし、**アプリとは別の端末**で自分で実行します。`tela` が PATH にない場合は先頭を `& 'D:\tela\bin\tela.exe' serve` のように変更します。MP4 のエンコードにはサーバー側の FFmpeg が必要です。
4. 右上の接続画面で `http://127.0.0.1:8765`（`/v1` なし）と必要なら API キーを入力し、「接続を確認」を押します。API キーは永続化しません。ローカル以外への接続では信頼できる HTTPS サーバーを推奨します。
5. モデルを確認し、プロンプトを入力します。まずは Base、0.5mp、22 または 73 フレーム程度から。開始・終了フレームは両方なし、どちらか一方、両方に対応。ループは開始画像を終了にも指定します。画像は選択したものだけをアップロードします。
6. 「動画を生成」。進捗は約1秒おきに確認します。完了後は自動保存し、アプリ内で再生できます。「別名で保存」でコピーも可能です。

### モデル配置の例

```text
D:\models\                        ← モデルルート
  diffusion_models\minimax_h3_fl2va_pruned_int8_convrot.safetensors
  text_encoders\…
  vae\minimax_h3_video_vae_int8_convrot.safetensors
  vae\minimax_h3_audio_vae_fp32.safetensors
  loras\…                         ← Turbo 利用時など
```

```powershell
tela serve --models 'D:\models' --checkpoint 'minimax_h3_fl2va_pruned_int8_convrot.safetensors' --listen '127.0.0.1:8765'
```

- GUI のファイル選択はサーバーの検索先そのものを変更しません。`/v1/models` の ID とファイル名を照合します。サーバー起動時だけ解決できるモデル（source が active の場合）はモデル指定を省略してサーバー既定を使います。同名ファイルが複数あるときはサーバー側の検索順が優先されます。
- 「外部起動用の設定」はコマンド作成専用です。量子化、VAE、テキストエンコーダー、VRAM 予算などは API では変更できません。変更したら外部で再起動してください。API 認証は `--api-key-file` を推奨します。追加引数に秘密情報を書かないでください。
- 8GB GPU では必要に応じて VRAM 上限を調整してください。INT4 の場合は対応チェックポイントと量子化 `dit=w4a8` を使用。Turbo は別途 LightX2V LoRA が必要です。INT4 では LoRA の末尾を `:branch` に変更します。実際の所要メモリ・速度は未計測です。
- [モデルと CLI の公式リファレンス](https://github.com/sfumato-ai/tela/blob/v0.5.25/docs/cli.md) / [FL2VA レシピ](https://github.com/sfumato-ai/tela/blob/v0.5.25/skills/tela/tasks/minimax-h3/i2v.md)。tela と各モデルの利用条件をそれぞれ確認してください。

## パラメーター

- 空欄は未送信でサーバー既定を継承。`size` は `WxH`（32の倍数）または `0.5mp` 等。幅と高さの指定も可能。H3 はフレーム数を `17k+5` に切り上げます。秒数は 24 fps 換算の目安です。
- `knots` のある場合は `steps` を送信しません。ステップ数を変更すると手動のシグマ列を解除します。Turbo の8ステップもシグマ列を使用します。
- LoRA、Dial、RefMod、extend、refs などは1行に1件。モデルはファイル名に変換します。ダイアログで選んだ素材は `@パス` として表示され、Rust で data URI に変換します。追加参照の `@パス|1mp|0..1|prompt` や延長の `@パス|:73:at=0` のように修飾子を指定できます。メディア全体で JSON 化後 256 MiB が目安です。
- 「追加パラメーター」では `options` を1行1つの `key=value` 形式、追加 JSON をオブジェクト形式で入力できます。追加 JSON は同名設定に優先します。送信前に「JSON」で確認可能。Remix 元 ID を指定すると `/v1/videos/{id}/remix` を使用します。モデルや設定の組み合わせによる制約はサーバーが判定します。
- HTTP で許可されたエンジン・H3 のオプションは [共通定義](https://github.com/sfumato-ai/tela/blob/v0.5.25/native/src/engine/options.cpp) と [H3 定義](https://github.com/sfumato-ai/tela/blob/v0.5.25/native/src/models/h3/options.cpp) を基準に実装。`checkpoint` は `model`、`inpaint_mask` は `mask` として指定します。CLI 専用の `render` 機能や別モデル専用のオプションが HTTP で有効になるわけではありません。

## 保存と復帰

- 動画保存先：`%LOCALAPPDATA%\studio.volth3.desktop\videos\`。履歴表示は直近100件で、古い動画も自動削除しません。設定・プロンプト・参照パスと処理中 ID は WebView のローカルストレージに保存します。
- 生成中と完了後のプレビュー、履歴に生成時間を表示します。tela が計測した処理時間（`elapsed_s`）を動画ごとに履歴に記録します。キュー待ちとダウンロードは含みません。計測値がない過去の履歴では表示しません。
- 一度に追跡するジョブは1件です。アプリを閉じてもサーバーは停止しません。再起動時は同じ URL で追跡を再開します。素材の再送信時はファイルを再選択してください。サーバー上の完了ジョブは既定で1時間後に期限切れになります。中止時の DELETE はサーバー上の成果物も削除します。

## 開発

Node.js 22.13+、pnpm、Rust（`rust-toolchain.toml`）、C++ Build Tools、WebView2 が必要です。

```powershell
pnpm install --frozen-lockfile
pnpm tauri dev
pnpm test
cargo test --manifest-path src-tauri/Cargo.toml
pnpm tauri build --no-bundle
```

`pnpm dev` 単体では Tauri IPC が使えないため、実運用には `pnpm tauri dev` またはビルド済み exe を使用してください。
