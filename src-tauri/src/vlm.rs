//! Short-lived, offline llama.cpp worker. This is independent of the tela server.
use crate::{
    Client, Result, Value, err,
    files::{self, Files, ModelFiles},
    json,
};
use serde::Deserialize;
use std::{
    io::{BufRead, BufReader},
    net::TcpListener,
    process::{Child, Command, Stdio},
    sync::Mutex,
    time::Duration,
};
use tauri::State;
use tokio::time::{sleep, timeout};
use uuid::Uuid;

#[derive(Default)]
pub struct Worker {
    child: Mutex<Option<Child>>,
}

impl Worker {
    pub fn stop(&self) {
        if let Ok(mut slot) = self.child.lock() {
            if let Some(child) = slot.as_mut() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

#[tauri::command]
pub fn stop_vlm(worker: State<'_, Worker>) {
    worker.stop();
}

struct Running<'a>(&'a Worker);
impl Drop for Running<'_> {
    fn drop(&mut self) {
        self.0.stop();
        if let Ok(mut slot) = self.0.child.lock() {
            *slot = None;
        }
    }
}

#[derive(Deserialize)]
pub struct Input {
    prompt: String,
    images: Vec<String>,
    cpu: bool,
}

fn chat_body(input: &Input, alias: &str) -> Result<Value> {
    if input.prompt.trim().is_empty() || input.prompt.chars().count() > 6000 {
        return Err("希望や下書きを短くしてください（指示文込みで6000文字まで）。".into());
    }
    if input.images.len() > 4 {
        return Err("プロンプト生成用の画像は4枚までです。".into());
    }
    let mut content = Vec::new();
    for image in &input.images {
        if !image.starts_with("data:image/jpeg;base64,") || image.len() > 2_000_000 {
            return Err("縮小画像の形式またはサイズが不正です。".into());
        }
        content.push(json!({"type":"image_url","image_url":{"url":image}}));
    }
    content.push(json!({"type":"text","text":input.prompt}));
    Ok(
        json!({"model":alias,"messages":[{"role":"user","content":content}],
        "max_tokens":768,"temperature":0.65,"stream":false}),
    )
}

fn command(files: &ModelFiles, port: u16, alias: &str, key: &str, cpu: bool) -> Command {
    let mut cmd = Command::new(&files.runtime);
    // Do not inherit a model URL, server override, RPC device or logging setup.
    for (name, _) in std::env::vars_os() {
        if name
            .to_string_lossy()
            .to_ascii_uppercase()
            .starts_with("LLAMA_ARG_")
        {
            cmd.env_remove(name);
        }
    }
    cmd.args([
        "--offline",
        "--host",
        "127.0.0.1",
        "--port",
        &port.to_string(),
        "--alias",
        alias,
        "--api-key",
        key,
        "--no-webui",
        "--parallel",
        "1",
        "--ctx-size",
        "6144",
        "--image-max-tokens",
        "768",
        "--reasoning",
        "off",
        "--log-colors",
        "off",
        "--model",
    ])
    .arg(&files.model)
    .arg("--mmproj")
    .arg(&files.projector)
    .stdin(Stdio::null())
    .stdout(Stdio::null())
    .stderr(Stdio::piped());
    if cpu {
        cmd.args([
            "--fit",
            "off",
            "--device",
            "none",
            "--gpu-layers",
            "0",
            "--no-mmproj-offload",
            "--no-kv-offload",
            "--no-op-offload",
        ])
        .env("CUDA_VISIBLE_DEVICES", "-1");
    } else {
        cmd.args(["--fit", "on", "--fit-target", "1024"]);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    cmd
}

fn memory_error(text: &str) -> bool {
    let text = text.to_ascii_lowercase();
    [
        "out of memory",
        "out_of_memory",
        "outofdevicememory",
        "out_of_device_memory",
        "not enough memory",
        "insufficient memory",
        "insufficient vram",
        "not enough vram",
        "outofmemory",
        "mem_object_allocation_failure",
        "failed to alloc",
        "cannot allocate",
        "cudamalloc failed",
        "vram exhausted",
    ]
    .iter()
    .any(|s| text.contains(s))
}

async fn infer(
    exited: impl Fn() -> Result<bool>,
    base: &str,
    alias: &str,
    key: &str,
    body: Value,
) -> Result<String> {
    let client = Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(1))
        .build()
        .map_err(err)?;
    let ready = async {
        loop {
            if exited()? {
                return Err("VLM が起動できません。llama.cpp のバージョンとモデル・mmproj の組み合わせを確認してください。".to_string());
            }
            // Verify the random alias before sending any image or prompt to this port.
            let probe = client
                .get(format!("{base}/v1/models"))
                .bearer_auth(key)
                .timeout(Duration::from_secs(2))
                .send()
                .await;
            if let Ok(res) = probe {
                if res.status().is_success() {
                    let data = res.json::<Value>().await.map_err(err)?;
                    if data["data"][0]["id"] != alias {
                        return Err("ローカル VLM を識別できません。".into());
                    }
                    return Ok(());
                }
            }
            sleep(Duration::from_millis(300)).await;
        }
    };
    timeout(Duration::from_secs(120), ready)
        .await
        .map_err(|_| "VLM の起動がタイムアウトしました。")??;
    let raw = client
        .post(format!("{base}/v1/chat/completions"))
        .bearer_auth(key)
        .json(&body)
        .timeout(Duration::from_secs(300))
        .send()
        .await
        .map_err(err)?;
    let response: Value = raw.json().await.map_err(err)?;
    if let Some(message) = response["error"]["message"].as_str() {
        return Err(message.chars().take(450).collect());
    }
    response["choices"][0]["message"]["content"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .ok_or_else(|| "VLM から回答がありません。".into())
}

#[tauri::command]
pub async fn generate_prompt(
    files: State<'_, Files>,
    worker: State<'_, Worker>,
    input: Input,
) -> Result<String> {
    let files = files.model_files()?;
    files::validate("runtime", &files.runtime)?;
    files::validate("model", &files.model)?;
    files::validate("projector", &files.projector)?;
    let alias = Uuid::new_v4().to_string();
    let key = Uuid::new_v4().to_string();
    let body = chat_body(&input, &alias)?;
    let port = TcpListener::bind("127.0.0.1:0")
        .map_err(err)?
        .local_addr()
        .map_err(err)?
        .port();
    let stderr = {
        let mut slot = worker.child.lock().map_err(err)?;
        if slot.is_some() {
            return Err("VLM は実行中です。".into());
        }
        let mut child = command(&files, port, &alias, &key, input.cpu)
            .spawn()
            .map_err(|e| format!("llama-server.exe を起動できません: {e}"))?;
        let stderr = child.stderr.take().unwrap();
        *slot = Some(child);
        stderr
    };
    let running = Running(&worker);
    // Drain logs continuously; do not persist prompts or paths in a log file.
    let logs = tauri::async_runtime::spawn_blocking(move || {
        let mut oom = false;
        for line in BufReader::new(stderr)
            .split(b'\n')
            .map_while(std::result::Result::ok)
        {
            oom |= memory_error(&String::from_utf8_lossy(&line));
        }
        oom
    });
    let result = infer(
        || {
            let mut slot = worker.child.lock().map_err(err)?;
            let child = slot.as_mut().ok_or("VLM は終了しています。")?;
            Ok(child.try_wait().map_err(err)?.is_some())
        },
        &format!("http://127.0.0.1:{port}"),
        &alias,
        &key,
        body,
    )
    .await;
    drop(running);
    let oom = logs.await.map_err(err)?;
    result.map_err(|message| {
        if oom || memory_error(&message) {
            if input.cpu {
                "メモリ不足です。小さい量子化モデルを選ぶか画像を減らしてください。".into()
            } else {
                "GPU_MEMORY".into()
            }
        } else {
            message
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    #[test]
    fn offline_and_cpu_flags_cover_both_models() {
        let files = ModelFiles {
            runtime: "llama-server.exe".into(),
            model: "model path/tiny.gguf".into(),
            projector: "model path/mmproj.gguf".into(),
        };
        for cpu in [false, true] {
            let cmd = command(&files, 5555, "alias", "private", cpu);
            let args: Vec<_> = cmd.get_args().map(|s| s.to_str().unwrap()).collect();
            assert!(args.contains(&"--offline"));
            assert!(args.windows(2).any(|a| a == ["--host", "127.0.0.1"]));
            assert!(
                args.windows(2)
                    .any(|a| a == ["--model", "model path/tiny.gguf"])
            );
            assert!(
                args.windows(2)
                    .any(|a| a == ["--mmproj", "model path/mmproj.gguf"])
            );
            assert_eq!(args.contains(&"--no-mmproj-offload"), cpu);
            assert_eq!(args.windows(2).any(|a| a == ["--gpu-layers", "0"]), cpu);
        }
        assert!(memory_error("CUDA error: out of memory"));
        assert!(memory_error("VK_ERROR_OUT_OF_DEVICE_MEMORY"));
        assert!(!memory_error("invalid magic characters: expected GGUF"));
    }

    #[test]
    fn only_scaled_inline_images_are_accepted() {
        let mut input = Input {
            prompt: "fly".into(),
            images: vec!["https://example.com/a.jpg".into()],
            cpu: false,
        };
        assert!(chat_body(&input, "vlm").is_err());
        input.images = vec!["data:image/jpeg;base64,YWJj".into(); 5];
        assert!(chat_body(&input, "vlm").is_err());
        input.images.truncate(2);
        let body = chat_body(&input, "vlm").unwrap();
        let content = &body["messages"][0]["content"];
        assert_eq!(content[0]["image_url"]["url"], input.images[0]);
        assert_eq!(content[2]["text"], "fly");
    }

    #[test]
    fn verify_instance_before_sending_prompt() {
        for alias in ["other", "local"] {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let base = format!("http://{}", listener.local_addr().unwrap());
            let stub = std::thread::spawn(move || {
                let mut responses = vec![("GET /v1/models", json!({"data":[{"id":alias}]}))];
                if alias == "local" {
                    responses.push((
                        "POST /v1/chat/completions",
                        json!({"choices":[{"message":{"content":"  fly  "}}]}),
                    ));
                }
                for (path, result) in responses {
                    let (mut stream, _) = listener.accept().unwrap();
                    let mut data = [0; 4096];
                    let n = stream.read(&mut data).unwrap();
                    let headers = String::from_utf8_lossy(&data[..n]);
                    assert!(headers.starts_with(path));
                    assert!(
                        headers
                            .to_lowercase()
                            .contains("authorization: bearer private")
                    );
                    let body = result.to_string();
                    write!(
                        stream,
                        "HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",
                        body.len(),
                        body
                    )
                    .unwrap();
                }
            });
            let response = tauri::async_runtime::block_on(infer(
                || Ok(false),
                &base,
                "local",
                "private",
                json!({}),
            ));
            if alias == "local" {
                assert_eq!(response.unwrap(), "fly");
            } else {
                assert!(response.unwrap_err().contains("識別"));
            }
            stub.join().unwrap();
        }
    }
}
