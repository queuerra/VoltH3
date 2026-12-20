# VoltH3 desktop stack research

December 19, 2026 · [sfumato-ai/tela v0.5.25](https://github.com/sfumato-ai/tela/releases/tag/v0.5.25)

This design note compares the documentation with the server implementation released on December 18. The review did not include inference runs or GUI benchmarks.

## Recommendation

For a Windows 11 client that saves media locally and provides a history view, use Tauri 2, React, TypeScript and Vite. For browser access from other computers or phones, a React web app is a simpler choice. Both designs delegate inference to an existing `tela serve` instance over HTTP.

| Stack | Best fit | Considerations |
| --- | --- | --- |
| Tauri 2 and React | Windows file access, history and future launcher integration | WebView2 renders the UI. Rust handles authentication and files and requires its own build tools. |
| Web app | API experiments and multiple devices | Browser folder permissions and authenticated media need extra care. Use the Vite proxy in development and a same-origin proxy or `--cors-origin` in production. |
| Electron and React | An all-TypeScript desktop app | The main process can handle HTTP and storage. Distribution includes Chromium and Node.js updates. |
| C# and WPF | Windows-only .NET development | HttpClient and file APIs are straightforward. Reusing the UI in a browser is harder. |

## Proposed architecture

- Keep settings, job tracking and preview components separate. Use React state and isolate native commands behind a client interface.
- Send Tauri commands to Rust, using reqwest and serde with `http://127.0.0.1:8765` by default. Handle tela-specific health, memory and job endpoints directly. Add Bearer credentials in Rust and keep keys out of history and persistent browser storage.
- Stream media into temporary files and rename them on completion. Pass paths and metadata to the UI. Restrict `assetProtocol` access to output files and use `convertFileSrc` for playback. Test seeking in WebView2. JSON sidecars are an option for generation settings, with SQLite if search becomes necessary.
- Connect to an existing server for the first version. Defer bundling and process management. Review the tela BUSL-1.1 terms and the separate model terms before commercial use or hosting.

## API behavior and design implications

| Operation | Client behavior |
| --- | --- |
| Connection | Read `ready`, GPU and free VRAM from `GET /health`. HTTP 200 is possible during startup. Verify authentication separately with `GET /v1/models`. |
| Images (research only) | `POST /v1/images/generations` is synchronous. Show elapsed time. With URL responses, save `/v1/images/{id}/content` immediately from the same server. Edits use multipart requests to `/v1/images/edits`. |
| Video | Save the job ID returned with HTTP 202 from `POST /v1/videos`. Poll `GET /v1/videos/{id}` about once per second. Resume by ID after reconnecting to avoid duplicate submissions. The optional SSE stream at `/events` reports progress, completion and errors without preview frames. |
| Storage | Download `GET /v1/videos/{id}/content` as MP4 immediately. Completed jobs expire after 3,600 seconds by default and may disappear earlier under storage or queue pressure. |
| Cancellation | `DELETE /v1/videos/{id}` also deletes output. A backend may return 409 for an active job. Offer separate actions for stopping tracking and deleting the job. |
| GPU | Submit one job at a time. When idle, use `POST /free` to release VRAM while keeping the server running. |

## Initial validation plan

1. Test readiness, model discovery and authentication errors. During the review the default port did not respond and `tela` was absent from PATH. Confirm the executable and port before testing.
2. For an image workflow, test generation, saving and history after restart. Record a nonzero seed for reproducibility. The server randomizes seed zero and typically omits the resulting seed from image responses.
3. Test progress, reconnecting, saving and playback with a short video before adding reference images, masks, LoRAs and advanced settings.

The review machine had an RTX 3060 Ti with 8 GiB, Node.js 22.13.0, pnpm 10, WebView2 and VS C++ Build Tools 2022. The installed Rust 1.85.0 was below the Rust 1.92 minimum for tauri 2.13.1. The review left this environment unchanged.

## Sources

- [Server options and defaults](https://github.com/sfumato-ai/tela/blob/v0.5.25/docs/cli.md#persistent-server--tela-serve)
- [Request examples](https://github.com/sfumato-ai/tela/blob/v0.5.25/skills/tela/tasks/serve.md)
- [Routing and image responses](https://github.com/sfumato-ai/tela/blob/v0.5.25/native/apps/tela/serve/routes.cpp)
- [Video jobs and SSE](https://github.com/sfumato-ai/tela/blob/v0.5.25/native/apps/tela/serve/jobs.cpp)
- [tela license](https://github.com/sfumato-ai/tela/blob/v0.5.25/LICENSE)
- [Tauri Windows prerequisites](https://v2.tauri.app/start/prerequisites/)
- [Rust version requirements](https://index.crates.io/ta/ur/tauri)
- [Local file display](https://v2.tauri.app/reference/javascript/api/namespacecore/#convertfilesrc)
- [External binaries](https://v2.tauri.app/develop/sidecar/)
- [Vite development proxy](https://vite.dev/config/server-options.html#server-proxy)
