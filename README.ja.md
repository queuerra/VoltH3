# Volth3

[English](README.md) · [リリース](https://github.com/queuerra/volth3/releases)

MiniMax H3 FL2VA / Ref2VA 用の Windows デスクトップクライアント。Tauri 2 / Rust / React / TypeScript。対象は [sfumato-ai/tela v0.5.25](https://github.com/sfumato-ai/tela/releases/tag/v0.5.25) の動画 API です。**tela の起動・停止やモデルのダウンロードは行いません。**

## 使い始める

1. Windows x64 用の `Volth3-<バージョン>-windows-x64.zip` と `.sha256` を取得し、[ハッシュを確認](README.md#quick-start)してから展開し、`volth3.exe` を開きます。WebView2 Runtime が必要です。tela、FFmpeg、モデルは同梱していません。
2. 右上の設定ボタン →「外部起動用の設定」→「モデルの場所」で、ダウンロードした FL2VA または Ref2VA のチェックポイント、必要に応じてテキストエンコーダー、動画・音声 VAE、モデルルートを指定します。すでに目的のモデルで起動している場合はこの設定は不要です。
3. 下部に表示される PowerShell コマンドをコピーし、**アプリとは別の端末**で自分で実行します。`tela` が PATH にない場合は先頭を `& 'D:\tela\bin\tela.exe' serve` のように変更します。MP4 のエンコードにはサーバー側の FFmpeg が必要です。
4. 右上の接続画面で `http://127.0.0.1:8765`（`/v1` なし）と必要なら API キーを入力し、「接続を確認」を押します。API キーは永続化しません。ローカル以外への接続では信頼できる HTTPS サーバーを推奨します。
5. 生成設定でモデルとモードを確認し、素材とプロンプトを指定します。まずは Base、0.5mp、22 または 73 フレーム程度から。**FL2VA** では開始・終了画像は任意で、ループは開始画像を終了にも指定します。**Ref2VA** は下記の手順で画像・動画・音声を組み合わせます。
6. 「動画を生成」。進捗は約1秒おきに確認します。完了後は自動保存し、アプリ内で再生できます。「別名で保存」でコピーも可能です。

### Windows で tela を起動するスクリプト

下記の配置なら、手順 2・3 の代わりに [launch-tela.cmd](launch-tela.cmd) をダブルクリックします。FL2VA をオフラインで読み込み、`http://127.0.0.1:8765` で待ち受けます。起動したウィンドウは使用中は開いたままにし、終了するときは `Ctrl+C` を押してください。

- 実行ファイルはスクリプトから見て `..\tela\build\tela.exe`、次に PATH の順で探します。別の場所を使う場合は環境変数 `TELA_EXE` にフルパスを指定します。
- モデルは `%USERPROFILE%\MiniMax-H3\models`、次に `%USERPROFILE%\.tela\models` を検索します。環境変数 `TELA_MODELS` と `COMFYUI_MODELS` でそれぞれ変更できます。
- 標準のチェックポイントは `minimax_h3_fl2va_pruned_int8_convrot.safetensors` です。変更する場合は環境変数 `TELA_CHECKPOINT` にファイル名またはフルパスを指定します。

### モデル配置の例

```text
D:\models\                        ← モデルルート
  diffusion_models\minimax_h3_fl2va_pruned_int8_convrot.safetensors
  diffusion_models\minimax_h3_ref2va_pruned_int8_convrot.safetensors
  text_encoders\…
  vae\minimax_h3_video_vae_int8_convrot.safetensors
  vae\minimax_h3_audio_vae_fp32.safetensors
  loras\…                         ← Turbo / Pika / AnyFlow 利用時など
```

```powershell
tela serve --models 'D:\models' --checkpoint 'minimax_h3_fl2va_pruned_int8_convrot.safetensors' --listen '127.0.0.1:8765'
```

- GUI のファイル選択はサーバーの検索先そのものを変更しません。`/v1/models` の ID とファイル名を照合します。サーバー起動時だけ解決できるモデル（source が active の場合）はモデル指定を省略してサーバー既定を使います。同名ファイルが複数あるときはサーバー側の検索順が優先されます。
- 「外部起動用の設定」はコマンド作成専用です。量子化、VAE、テキストエンコーダー、VRAM 予算などは API では変更できません。変更したら外部で再起動してください。API 認証は `--api-key-file` を推奨します。追加引数に秘密情報を書かないでください。
- 8GB GPU では必要に応じて VRAM 上限を調整してください。INT4 の場合は対応チェックポイントと量子化 `dit=w4a8` を使用。FL2VA の Turbo には LightX2V LoRA が必要です。プリセット適用時、モデル名に `int4` / `w4a8` / `nvfp4` があれば LoRA に `:branch` を使います。それ以外は `:fold` です。実際の精度に合わせて確認してください。実際の所要メモリ・速度は未計測です。
- [モデルと CLI の公式リファレンス](https://github.com/sfumato-ai/tela/blob/v0.5.25/docs/cli.md) / [FL2VA レシピ](https://github.com/sfumato-ai/tela/blob/v0.5.25/skills/tela/tasks/minimax-h3/i2v.md)。tela と各モデルの利用条件をそれぞれ確認してください。

## Ref2VA で参照素材から動画を作る

1. `tela serve` の `--checkpoint` に例の `minimax_h3_ref2va_pruned_int8_convrot.safetensors` を指定するか、起動済みサーバーのモデル一覧から選択します。ファイル名の `ref2va` / `fl2va` で画面を自動切り替えします。独自名のモデルは先にモードを選んでください。モードごとに下書き・素材を別々に保持します。モードボタンで初めて切り替えるときは対応モデルが一覧に1つならそれを選択、そうでなければサーバー既定になります。**モード名は API には送らず、実際の処理はチェックポイントが決めます。**
2. 「参照素材」の **画像**（PNG / JPEG / WebP / BMP）、**動画**（MP4 / MOV / WebM）、**音声**（WAV / MP3 / FLAC / OGG）から複数選択します。動画と単独音声はそれぞれ最大16件。例：被写体の画像1枚と動きのガイド動画1本。矢印で並べ替え、ファイル名で再選択、×で削除します。詳細設定の `refs` と同じリストです。動画・音声のプレビュー可否は WebView2 のコーデックに依存します。
3. 画像のサイズは `match` / `max` / `0.92mp` / `736x1312` など、動画は `0.23mp` などの MP 指定です。窓は長尺生成時の対象（0始まり、例 `0..2`）。「プロンプト専用」は画像・動画をプロンプト解釈だけに使います。追加のキーフレームも任意で指定できます。`pins` は参照画像の順に `none,0` などと指定し、プロンプト専用の画像は固定しないでください。
4. タグを押して `<Picture 1>`、`<Video 1>`、`<Audio 1>` などを挿入します。画像・動画は種類ごとに1始まり。`input_reference` は `refs` より前、Remix 元は先頭の動画です。音声付き動画と単独音声の併用時は「単独音声より前の動画音声数」で挿入番号を調整します。並べ替え後、既に入力したプロンプトの番号は自動更新されません。空欄の「6項目のひな形」から、外観・動き・音のどれを各素材から引き継ぐか具体的に書くのがおすすめです。
5. フレーム数・秒数を空欄にすると先頭動画の長さに合わせます（24 fps、`17k+5` に切り下げ）。音声は空欄でサーバー既定、`forced` で音源を再利用、`forced:0.4s-2.8s` で区間を固定、`generate` で生成、`none` で無音です。無音動画では `generate` か `none` を指定してください。動画が複数のとき `forced` には単独音声1件が必要です。複数の単独音声には `generate` を使用します。
6. **Base（25ステップ）** は追加 LoRA 不要です。**Pika（6ステップ、LCM）** は `pika_h3_flex_ref2va_v1_bf16.safetensors`、**AnyFlow（4ステップ、Euler）** は `anyflow2_h3_ref2va_33b_4step_bf16.safetensors` をサーバーの `loras` に置いてください。プリセットは既存の LoRA とサンプリング設定を置き換えます。

[Ref2VA 公式レシピ](https://github.com/sfumato-ai/tela/blob/v0.5.25/skills/tela/tasks/minimax-h3/ref2v.md) / [プロンプトの書き方](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/docs/VIDEO_PROMPT_WRITING_GUIDE_ref_en.md)

## プロンプトを生成する（任意）

プロンプト欄の下の「プロンプトを生成」を開きます。tela に接続していなくても使えます。動画生成と候補生成は同時には実行しません。

### 起動済みの OpenAI 互換 API を使う

1. **「OpenAI 互換 API」** を選び、動画用の tela とは別にベース URL を指定します。`/v1` は省略できます。認証が必要なら API キーを入力します（Bearer 認証）。
   - **Ollama**：`http://127.0.0.1:11434/v1`。Ollama アプリか `ollama serve` を起動し、使うモデルをあらかじめ用意します。
   - **llama-server**：`http://127.0.0.1:8080/v1`。起動時にポートを変更した場合はそれに合わせます。画像も使う場合は画像対応モデルと対応する mmproj で起動してください。
2. 「モデル一覧を取得」で `GET /v1/models` の結果からモデル ID を選びます。1件のみで入力欄が空なら自動で入ります。一覧取得に対応しないサーバーでは ID を直接入力できます。
3. 画像対応モデルで画像を使う場合だけ「縮小画像も送信する」をオンにします。初期状態では画像を送らず、テキスト専用モデルも使えます。
4. 「希望する内容」に動きや演出を日本語などで書いて「候補を生成」を押します。`POST /v1/chat/completions` に下書き・希望・生成条件と、指定した場合のみ縮小画像を送信します。候補を編集して「プロンプト欄に反映」を押すまで、元の文章は変わりません。

接続先は信頼できるサーバーを指定し、別のマシンには HTTPS で接続してください。生成に成功した URL とモデル ID は記憶します。API キーと画像送信の選択は保存せず、接続先を変更したときもリセットします。「中止」は通信を切断します。サーバーの処理が止まるかどうかはサーバー側の仕様によります。アプリは外部サーバーを起動・停止しません。

### ローカル VLM をアプリから起動する

「ローカル VLM を起動」を選び、手元の **`llama-server.exe`**（[llama.cpp](https://github.com/ggml-org/llama.cpp/releases) b11136 相当、付属 DLL も必要）、**VLM 本体の GGUF**、**同じモデル用の画像プロジェクター `mmproj` の GGUF** を選びます。実行ファイルは信頼できる配布元のものを使用してください。アプリがモデルをダウンロードすることはありません。

小型モデルの候補は Qwen3-VL-2B-Instruct 系の Q4 量子化版などです。無検閲版（uncensored / abliterated）も、llama.cpp の画像入力に対応し、適合する mmproj とチャットテンプレートがあれば使用できます。応答の傾向は選んだモデルに依存します。

「候補を生成」を押したときのみオフライン指定で `llama-server.exe` を `127.0.0.1` の一時ポートで起動し、完了・失敗・中止時に終了します。自動設定では空き VRAM に合わせて配分し、メモリ確保に失敗したときは CPU で一度再試行します。「CPU のみ」なら最初から本体と mmproj の両方を CPU で処理します。低速になるため、時間がかかるときは小さいモデルに替えるか画像を減らしてください。tela の VRAM を自動で解放することはありません。

### 候補生成に使う情報

指示文はアプリが用意し、現在の下書き、希望、長さと音声設定を加えます。FL2VA は開始・終了に沿った英語の文章、Ref2VA は参照タグを使った6項目の構成を指示します。画像を使う場合は、開始・終了フレーム、Ref2VA の `input_reference`、`refs` の順に最大4枚（長辺768px以下の JPEG）を添付します。動画と音声の中身は読み取らずタグだけを使うので、必要な動きや音は希望欄に書いてください。

## パラメーター

- 空欄は未送信でサーバー既定を継承。`size` は `WxH`（32の倍数）または `0.5mp` 等。幅と高さの指定も可能。H3 はフレーム数を `17k+5` に切り上げます。秒数は 24 fps 換算の目安です。
- `knots` のある場合は `steps` を送信しません。ステップ数を変更すると手動のシグマ列を解除します。Turbo / Pika / AnyFlow もシグマ列を使用します。
- LoRA、Dial、RefMod、extend、refs などは1行に1件。モデルはファイル名に変換します。ダイアログで選んだ素材は `@パス` として表示され、Rust で data URI に変換します。追加参照の `@パス|1mp|0..1|prompt` や延長の `@パス|:73:at=0` のように修飾子を指定できます。メディア全体で JSON 化後 256 MiB が目安です。
- 「追加パラメーター」では `options` を1行1つの `key=value` 形式、追加 JSON をオブジェクト形式で入力できます。追加 JSON は同名設定に優先します。送信前に「JSON」で確認可能。Remix 元 ID を指定すると `/v1/videos/{id}/remix` を使用します。モデルや設定の組み合わせによる制約はサーバーが判定します。
- HTTP で許可されたエンジン・H3 のオプションは [共通定義](https://github.com/sfumato-ai/tela/blob/v0.5.25/native/src/engine/options.cpp) と [H3 定義](https://github.com/sfumato-ai/tela/blob/v0.5.25/native/src/models/h3/options.cpp) を基準に実装。`checkpoint` は `model`、`inpaint_mask` は `mask` として指定します。CLI 専用の `render` 機能や別モデル専用のオプションが HTTP で有効になるわけではありません。

## 保存と復帰

- 動画保存先：`%LOCALAPPDATA%\studio.volth3.desktop\videos\`。履歴表示は直近100件で、古い動画も自動削除しません。設定・プロンプト・参照パスと処理中 ID は WebView のローカルストレージに保存します。
- ファイル選択画面から指定した画像（直近256件）のプレビュー許可と VLM の3つの選択先は、同じアプリデータ内の `selections.json` に保存します。開始・終了フレームは再起動後も表示されます。旧版で選択した画像や移動した画像が「要再選択」になったときは一度選び直してください。プレビュー許可は tela への送信許可とは別です。
- 生成中と完了後のプレビュー、履歴に生成時間を表示します。tela が計測した処理時間（`elapsed_s`）を動画ごとに履歴に記録します。キュー待ちとダウンロードは含みません。計測値がない過去の履歴では表示しません。
- 一度に追跡するジョブは1件です。アプリを閉じてもサーバーは停止しません。再起動時は同じ URL で追跡を再開します。素材の再送信時はファイルを再選択してください。サーバー上の完了ジョブは既定で1時間後に期限切れになります。中止時の DELETE はサーバー上の成果物も削除します。

## 開発

Node.js 22.13+、pnpm、Rust（`rust-toolchain.toml`）、C++ Build Tools、WebView2 が必要です。

```powershell
pnpm install --frozen-lockfile
pnpm tauri dev
pnpm test
cargo test --manifest-path src-tauri/Cargo.toml
pnpm release:win
```

`pnpm release:win` は `src-tauri/target/release/volth3.exe` と、`release/` 内の配布用 ZIP・SHA-256 ファイルを作成します。実行ファイルだけを作る場合は `pnpm tauri build --no-bundle` を実行してください。

`pnpm dev` 単体では Tauri IPC が使えないため、実運用には `pnpm tauri dev` またはビルド済み exe を使用してください。
