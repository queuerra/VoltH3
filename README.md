# VoltH3

**A Windows desktop client for generating MiniMax H3 videos with [tela](https://github.com/sfumato-ai/tela).** Start with a text prompt, guide a shot with opening and closing frames, or combine images, video and audio references. Review the request, track the render and play the downloaded MP4 without leaving the app.

[Releases](https://github.com/queuerra/volth3/releases) · [Quick start](#quick-start) · [Run tela locally](#run-tela-locally) · [Prompt assistant](#prompt-assistant) · [Troubleshooting](#troubleshooting) · [Build](#build-from-source)

![VoltH3 showing a paper boat prompt, optional keyframes and the FL2VA generation settings](docs/volth3.png)

VoltH3 connects to a running tela server for video generation. The GPU and model files belong on the machine running tela, which can be a different computer. You do not need a language model to write prompts by hand.

## Quick start

1. **Install the client.** Download `VoltH3-<version>-windows-x64.zip` and its `.sha256` file from [Releases](https://github.com/queuerra/volth3/releases), or [build from source](#build-from-source). Verify the archive, extract it and run `VoltH3.exe`. No installer is required. On Windows x64 you need the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
2. **Connect to tela.** Use a running [tela v0.5.25](https://github.com/sfumato-ai/tela/releases/tag/v0.5.25) server with an H3 checkpoint and FFmpeg, or [start your own](#run-tela-locally). Click the connection status at the top right. Enter `http://127.0.0.1:8765` **without `/v1`**, supply the API key if required and click **Test connection**. Wait for **tela connected**.
3. **Set up a short shot.** Under **Generation settings**, select **FL2VA** and a matching server checkpoint. Choose **Base · 25**, resolution `0.5mp` and `73` frames (about 3 seconds at 24 fps). Leave both keyframes empty for a text-only shot.
4. In **Prompt**, describe the scene you want to generate.

   > A paper boat floats down a shallow stream. The camera follows at water level as the boat passes through a patch of golden sunlight. Soft ripples and birdsong.

5. Click **Generate video**. The app polls the job, saves the finished MP4 and opens it in the player. Use **Save as** for a copy or **History** to revisit the shot.

<details>
<summary>Verify the download in PowerShell</summary>

Run this in the download folder, replacing the example version if necessary. The result should be `True`. If it is `False`, do not run the executable.

```powershell
$zip = 'VoltH3-0.1.0-windows-x64.zip'
$expected = (Get-Content "$zip.sha256" -Raw).Split(' ')[0]
(Get-FileHash $zip -Algorithm SHA256).Hash -eq $expected
```

The checksum checks file integrity. The executable is not code-signed. Obtain both files from a trusted release.

</details>

## Run tela locally

Skip this section if you already have a server. The ZIP does **not** contain tela, FFmpeg, model weights or a prompt server. Install them separately. See the [tela CLI and model guide](https://github.com/sfumato-ai/tela/blob/v0.5.25/docs/cli.md) for supported GPUs, drivers and model downloads.

### Windows launcher

Double-click `launch-tela.cmd` or run it from PowerShell. It starts `tela serve` in offline mode on `127.0.0.1:8765`. Keep the console open; press **Ctrl+C** to stop it. The launcher is separate from the app. Closing VoltH3 does not stop tela.

| Environment variable | Default when unset |
| --- | --- |
| `TELA_EXE` | `..\tela\build\tela.exe` relative to the script, then `tela.exe` on `PATH` |
| `TELA_MODELS` | `%USERPROFILE%\MiniMax-H3\models` (primary model folder) |
| `COMFYUI_MODELS` | `%USERPROFILE%\.tela\models` (fallback, useful when the video VAE lives here) |
| `TELA_CHECKPOINT` | `minimax_h3_fl2va_pruned_int8_convrot.safetensors` |

Example for a custom installation. Run this from the extracted folder:

```powershell
$env:TELA_EXE = 'D:\tela\tela.exe'
$env:TELA_MODELS = 'D:\models'
$env:TELA_CHECKPOINT = 'minimax_h3_ref2va_pruned_int8_convrot.safetensors'
.\launch-tela.cmd
```

### Manual setup

A typical model directory looks like this. Only the checkpoint for your workflow is required, along with a compatible text encoder and codecs.

```text
D:\models\
  diffusion_models\minimax_h3_fl2va_pruned_int8_convrot.safetensors
  diffusion_models\minimax_h3_ref2va_pruned_int8_convrot.safetensors
  text_encoders\qwen3vl_32b_minimax_h3_int4.safetensors
  vae\minimax_h3_video_vae_int8_convrot.safetensors
  vae\minimax_h3_audio_vae_fp32.safetensors
  loras\                       (optional accelerated presets)
```

If everything is in **one** model directory, you can run the following instead of the launcher. `--models` disables fallback folders.

```powershell
tela serve --models 'D:\models' --checkpoint 'minimax_h3_fl2va_pruned_int8_convrot.safetensors' --listen '127.0.0.1:8765'
```

For a custom command, open **Connection and models → External launch settings**. Select paths, quantization and memory limits. Copy the generated PowerShell command and run it in a separate terminal on the server. Changing these fields does **not** reconfigure a running server. For authentication, prefer `--api-key-file` and keep secrets out of saved command options.

## Choose a workflow

**The checkpoint determines the actual workflow.** VoltH3 recognizes `fl2va` and `ref2va` in model names and keeps separate drafts for the two modes. For a custom name, select the mode manually and check the checkpoint. Choosing a local checkpoint file matches its name against `GET /v1/models`; it does not upload weights or change the server's search paths.

### FL2VA: text or keyframes

- For text-to-video, describe the subject, action, camera movement, lighting and sound.
- For image-to-video, add **Opening frame**. Add **Closing frame** to specify the final composition. Describe how the shot moves between them.
- **Loop** copies the opening image to the closing slot. **Swap** reverses the two frames.

### Ref2VA: combine references

1. Choose a Ref2VA checkpoint. Under **References**, select **Image** (PNG, JPEG, WebP, BMP), **Video** (MP4, MOV, WebM) or **Audio** (WAV, MP3, FLAC, OGG). You can add up to 16 videos and 16 standalone audio clips.
2. Click a reference tag to insert it at the cursor. For example: *Keep the yellow raincoat from `<Picture 1>`. Follow the walking pace and camera motion of `<Video 1>`. Use `<Audio 1>` for the rain.* Use **Six-section template** in an empty prompt for a structured draft.
3. Check tag numbers after reordering; existing text is not renumbered. `input_reference` comes before the reference list. A remix source counts as the first video. When mixing soundtracks and audio clips, set the number of video soundtracks preceding standalone audio.
4. Leave length blank to follow the first guide video. Set **Audio** to `generate` for new sound, `none` for silence or `forced` to reuse a source. For silent guides, choose `generate` or `none`. With multiple videos, `forced` needs one standalone audio clip.

[FL2VA recipe](https://github.com/sfumato-ai/tela/blob/v0.5.25/skills/tela/tasks/minimax-h3/i2v.md) · [Ref2VA recipe](https://github.com/sfumato-ai/tela/blob/v0.5.25/skills/tela/tasks/minimax-h3/ref2v.md) · [MiniMax reference prompt guide](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/docs/VIDEO_PROMPT_WRITING_GUIDE_ref_en.md)

### Presets and advanced controls

| Workflow | Preset | Steps | Required LoRA in the server's `loras` directory |
| --- | --- | ---: | --- |
| Both | Base | 25 | None |
| FL2VA | Turbo | 8 | `minimax_h3_fl2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors` |
| Ref2VA | Pika | 6 | `pika_h3_flex_ref2va_v1_bf16.safetensors` |
| Ref2VA | AnyFlow | 4 | `anyflow2_h3_ref2va_33b_4step_bf16.safetensors` |

Presets replace LoRA and sampling settings. For accelerated presets, model names containing `int4`, `w4a8` or `nvfp4` select `:branch`; other names select `:fold`. Check the actual quantization when using a custom filename.

- **Size and duration:** use a megapixel target or dimensions divisible by 32, such as `768x448`. Explicit frame counts round up to `17k + 5`; guide-derived counts round down. Seconds assume 24 fps.
- **Reference settings** let you specify an image size such as `match`, `max`, `0.92mp` or `736x1312`. Video references take a megapixel target such as `0.23mp`. Use a zero-based window range like `0..2` to limit a reference to part of a long clip. **Prompt only** skips VAE encoding. Use `none` in `pins` for each prompt-only image.
- **Sampling:** a custom sigma sequence (`knots`) takes precedence over `steps`. Editing the step count clears the sequence.
- **Request preview:** click **JSON** before submitting. Empty fields generally inherit server defaults. Use one entry per line for LoRAs, Dials, RefMods and references. For example, `@image.png|1mp|0..1|prompt` sets the size, window and prompt-only flag for a reference. Extra JSON overrides fields with the same name. A remix ID switches to `POST /v1/videos/{id}/remix`.

## Prompt assistant

Open **Generate prompt** beneath the editor. This works even when tela is disconnected. It drafts an English shot description for FL2VA or a structured, tagged prompt for Ref2VA. Video and prompt generation run one at a time.

| Option | Setup |
| --- | --- |
| Ollama | Start the Ollama app or `ollama serve` with an installed model. Use `http://127.0.0.1:11434/v1`. |
| llama-server | Start a server with your model. The usual URL is `http://127.0.0.1:8080/v1`. |
| Other OpenAI-compatible API | Enter the base URL and optional Bearer key. The `/v1` suffix is optional. |
| Local VLM | Choose **Start local VLM** and select a trusted [llama-server.exe](https://github.com/ggml-org/llama.cpp/releases), a vision GGUF and its matching `mmproj` GGUF. Keep the runtime DLLs beside the executable. |

For a running server, select **OpenAI-compatible API**. Click **Fetch models** or enter a model ID manually if `GET /v1/models` is unavailable. **This URL is separate from the video server.** The assistant uses `POST /v1/chat/completions`.

Enter your intent in **Instructions** and click **Generate suggestion**. Edit the result, then click **Apply to prompt**. Your draft is not replaced until you apply the suggestion.

**What gets sent:** the API receives your draft, instructions and generation details. Images are off by default for external APIs. Enable **Send thumbnails** only for a trusted vision model. The assistant uses up to four JPEG thumbnails (long edge at most 768 px), starting with keyframes. Video and audio are represented by tags only. The local VLM option starts a temporary offline worker on loopback, retries once on CPU after a GPU memory failure and stops the worker when done.

## Files, privacy and recovery

- Finished MP4s are stored in `%LOCALAPPDATA%\studio.volth3.desktop\videos\`. History shows the latest 100 entries; older files are not automatically deleted. Reported generation time excludes queueing and downloading. Download completed jobs promptly. By default, tela expires them after one hour.
- Settings, drafts, reference paths and the active job ID are saved locally. `selections.json` stores recent image preview permissions and local VLM paths. Preview permission does not authorize a new upload after restart.
- Selected media is sent to **the configured tela server** when you submit a video job. Use trusted HTTPS endpoints for remote servers. Neither API key is persisted. Do not put credentials in URLs or saved options.
- VoltH3 tracks one video job at a time and resumes tracking at the same URL after restart. Re-enter the API key if necessary. **Cancelling a video job also deletes its server-side output.** Cancelling an external prompt request disconnects the client; the server may keep processing.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| `tela disconnected` | Wait for `serve ready`. Test `Invoke-RestMethod http://127.0.0.1:8765/health` in PowerShell. Check the port, key and absence of `/v1` in the video URL. |
| Checkpoint unavailable | Refresh the server model list. Check the server's model roots, not just the path on the client. |
| `Select again` or upload failure | Select the files again after restarting. Reduce media size if the encoded request approaches 256 MiB. |
| Out of GPU memory | Try `0.5mp`, 22 frames and Base. Close other GPU workloads or adjust tela's `--vram-budget`. For a local prompt worker, try **CPU only**. |
| Missing MP4 or no playback | Check FFmpeg on the server. If a saved file plays externally, check WebView2 and local codec support. |
| Prompt server rejects images | Turn image sending off or choose a vision model with the appropriate projector. |

## Build from source

On Windows x64, install [Node.js](https://nodejs.org/) 22.13+, pnpm 10, [Rust via rustup](https://rustup.rs/) with the MSVC toolchain, Visual Studio C++ Build Tools with the Windows SDK, and WebView2. The repository pins Rust in `rust-toolchain.toml`. See [Tauri's Windows prerequisites](https://v2.tauri.app/start/prerequisites/).

```powershell
pnpm install --frozen-lockfile
pnpm tauri dev
```

`pnpm dev` alone runs Vite without the native file and networking commands. To test and build a release, close the development app and run:

```powershell
pnpm test
cargo test --locked --manifest-path src-tauri/Cargo.toml
pnpm release:win
```

The standalone executable is `src-tauri/target/release/volth3.exe`. The packaging command also creates `release/VoltH3-<version>-windows-x64.zip` and its `.sha256` file. The ZIP includes the launcher, the English guide, the screenshot and third-party notices. To build only the executable, use `pnpm tauri build --no-bundle`.

## Contributing

[Report a bug](https://github.com/queuerra/volth3/issues) with your Windows, VoltH3 and tela versions, the workflow, checkpoint type and steps to reproduce. Redact credentials, private paths, prompts and media from logs and JSON. For a pull request, describe the behavior change and include relevant tests or screenshots. The React/TypeScript UI lives in `src/`; Tauri commands, HTTP requests and file access live in `src-tauri/src/`.

## Licensing

No license has been specified for VoltH3 itself yet. The third-party notices in the ZIP cover dependencies, not the application. tela, model weights, FFmpeg and any prompt runtime have their own terms; review them separately before use or redistribution.
