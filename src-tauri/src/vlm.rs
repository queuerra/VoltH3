//! Prompt generation via a private llama.cpp worker or a user-specified OpenAI API.
use crate::{
    Client, Method, Result, Server, Value, endpoint, err,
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
    task: Mutex<Option<Task>>,
}

enum Task {
    Local(Child),
    Api(tokio::task::AbortHandle),
}

impl Worker {
    pub fn stop(&self) {
        if let Ok(mut slot) = self.task.lock() {
            match slot.as_mut() {
                Some(Task::Local(child)) => {
                    let _ = child.kill();
                    let _ = child.wait();
                }
                Some(Task::Api(request)) => request.abort(),
                None => {}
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
        if let Ok(mut slot) = self.0.task.lock() {
            *slot = None;
        }
    }
}

#[derive(Deserialize)]
pub struct Input {
    prompt: String,
    images: Vec<String>,
    #[serde(default)]
    cpu: bool,
}

#[derive(Deserialize)]
pub struct PromptApi {
    server: Server,
    model: String,
}

fn chat_body(input: &Input, alias: &str) -> Result<Value> {
    if input.prompt.trim().is_empty() || input.prompt.chars().count() > 6000 {
        return Err("Shorten your draft or instructions. The full prompt can contain up to 6,000 characters.".into());
    }
    if input.images.len() > 4 {
        return Err("Use up to four images for prompt generation.".into());
    }
    let mut content = Vec::new();
    for image in &input.images {
        if !image.starts_with("data:image/jpeg;base64,") || image.len() > 2_000_000 {
            return Err("Invalid thumbnail format or size.".into());
        }
        content.push(json!({"type":"image_url","image_url":{"url":image}}));
    }
    let content = if content.is_empty() {
        json!(input.prompt)
    } else {
        content.push(json!({"type":"text","text":input.prompt}));
        Value::Array(content)
    };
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

fn client() -> Result<Client> {
    Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(5))
        .build()
        .map_err(err)
}

fn request(
    client: &Client,
    server: &Server,
    method: Method,
    route: &str,
) -> Result<reqwest::RequestBuilder> {
    let mut url = endpoint(&server.url, "")?;
    let base = url.path().trim_end_matches('/');
    let base = base.strip_suffix("/v1").unwrap_or(base);
    url.set_path(&format!("{base}/v1/{route}"));
    let mut req = client.request(method, url);
    if !server.key.is_empty() {
        req = req.bearer_auth(&server.key);
    }
    Ok(req)
}

async fn api_json(req: reqwest::RequestBuilder) -> Result<Value> {
    let raw = req.send().await.map_err(|e| {
        if e.is_timeout() {
            "The prompt API timed out.".to_string()
        } else {
            format!("Cannot connect to the prompt API. Check the URL and make sure the server is running. {e}")
        }
    })?;
    let status = raw.status();
    let data: Value = raw
        .json()
        .await
        .map_err(|_| format!("HTTP {status}: The API returned invalid JSON."))?;
    let error = &data["error"];
    if !status.is_success() || !error.is_null() {
        let message = error["message"]
            .as_str()
            .or_else(|| error.as_str())
            .unwrap_or("The API request failed.");
        return Err(format!(
            "HTTP {status}: {}",
            message.chars().take(450).collect::<String>()
        ));
    }
    Ok(data)
}

#[tauri::command]
pub async fn vlm_models(server: Server) -> Result<Vec<String>> {
    let req = request(&client()?, &server, Method::GET, "models")?;
    let response = api_json(req.timeout(Duration::from_secs(15))).await?;
    let models = response["data"]
        .as_array()
        .ok_or("Could not load models. Enter a model ID manually.")?;
    Ok(models
        .iter()
        .filter_map(|m| m["id"].as_str())
        .filter(|id| !id.trim().is_empty())
        .map(String::from)
        .collect())
}

async fn chat(client: &Client, server: &Server, body: Value) -> Result<String> {
    let req = request(client, server, Method::POST, "chat/completions")?;
    let response = api_json(req.json(&body).timeout(Duration::from_secs(300))).await?;
    response["choices"][0]["message"]["content"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .ok_or_else(|| "The model returned no answer.".into())
}

async fn generate_api(worker: &Worker, api: PromptApi, input: &Input) -> Result<String> {
    let model = api.model.trim();
    if model.is_empty() {
        return Err("Enter a model ID.".into());
    }
    let body = chat_body(input, model)?;
    let task = {
        let mut slot = worker.task.lock().map_err(err)?;
        if slot.is_some() {
            return Err("Prompt generation is already in progress.".into());
        }
        let task = tokio::spawn(async move { chat(&client()?, &api.server, body).await });
        *slot = Some(Task::Api(task.abort_handle()));
        task
    };
    let _running = Running(worker);
    task.await.map_err(err)?
}

async fn infer(
    exited: impl Fn() -> Result<bool>,
    server: &Server,
    alias: &str,
    body: Value,
) -> Result<String> {
    let client = client()?;
    let ready = async {
        loop {
            if exited()? {
                return Err("Could not start the VLM. Check the llama.cpp version and make sure the model and mmproj file match.".to_string());
            }
            // Verify the random alias before sending any image or prompt to this port.
            let probe = request(&client, server, Method::GET, "models")?
                .timeout(Duration::from_secs(2))
                .send()
                .await;
            if let Ok(res) = probe {
                if res.status().is_success() {
                    let data = res.json::<Value>().await.map_err(err)?;
                    if data["data"][0]["id"] != alias {
                        return Err("Could not verify the local VLM instance.".into());
                    }
                    return Ok(());
                }
            }
            sleep(Duration::from_millis(300)).await;
        }
    };
    timeout(Duration::from_secs(120), ready)
        .await
        .map_err(|_| "The VLM timed out during startup.")??;
    chat(&client, server, body).await
}

#[tauri::command]
pub async fn generate_prompt(
    files: State<'_, Files>,
    worker: State<'_, Worker>,
    input: Input,
    api: Option<PromptApi>,
) -> Result<String> {
    if let Some(api) = api {
        return generate_api(&worker, api, &input).await;
    }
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
        let mut slot = worker.task.lock().map_err(err)?;
        if slot.is_some() {
            return Err("The VLM is already running.".into());
        }
        let mut child = command(&files, port, &alias, &key, input.cpu)
            .spawn()
            .map_err(|e| format!("Could not start llama-server.exe: {e}"))?;
        let stderr = child.stderr.take().unwrap();
        *slot = Some(Task::Local(child));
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
            let mut slot = worker.task.lock().map_err(err)?;
            let Some(Task::Local(child)) = slot.as_mut() else {
                return Err("The VLM has stopped.".into());
            };
            Ok(child.try_wait().map_err(err)?.is_some())
        },
        &Server {
            url: format!("http://127.0.0.1:{port}"),
            key,
        },
        &alias,
        body,
    )
    .await;
    drop(running);
    let oom = logs.await.map_err(err)?;
    result.map_err(|message| {
        if oom || memory_error(&message) {
            if input.cpu {
                "Out of memory. Choose a smaller quantized model or use fewer images.".into()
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

    fn read_request(stream: &mut std::net::TcpStream) -> (String, Value) {
        let mut reader = BufReader::new(stream);
        let mut headers = String::new();
        while !headers.ends_with("\r\n\r\n") {
            assert_ne!(reader.read_line(&mut headers).unwrap(), 0);
        }
        let headers = headers.to_lowercase();
        let body = if let Some(length) = headers
            .lines()
            .find_map(|line| line.strip_prefix("content-length: "))
        {
            let mut bytes = vec![0; length.parse().unwrap()];
            reader.read_exact(&mut bytes).unwrap();
            serde_json::from_slice(&bytes).unwrap()
        } else {
            Value::Null
        };
        (headers, body)
    }

    fn respond(stream: &mut std::net::TcpStream, status: &str, data: Value) {
        let body = data.to_string();
        write!(
            stream,
            "HTTP/1.1 {status}\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",
            body.len(),
            body
        )
        .unwrap();
    }

    #[test]
    fn external_models_and_chat_use_selected_server() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/proxy/v1/", listener.local_addr().unwrap());
        let stub = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let (headers, _) = read_request(&mut stream);
            assert!(headers.starts_with("get /proxy/v1/models "));
            assert!(!headers.contains("authorization:"));
            respond(
                &mut stream,
                "200 OK",
                json!({"data":[{"id":"small:latest"},{"id":"large"}]}),
            );
            let (mut stream, _) = listener.accept().unwrap();
            let (headers, body) = read_request(&mut stream);
            assert!(headers.starts_with("post /proxy/v1/chat/completions "));
            assert!(headers.contains("authorization: bearer secret"));
            assert_eq!(body["model"], "small:latest");
            assert_eq!(body["stream"], false);
            assert_eq!(body["messages"], json!([{"role":"user", "content":"fly"}]));
            respond(
                &mut stream,
                "200 OK",
                json!({"choices":[{"message":{"content":"  over the sea  "}}]}),
            );
        });
        tauri::async_runtime::block_on(async {
            let models = vlm_models(Server {
                url: url.clone(),
                key: String::new(),
            })
            .await
            .unwrap();
            assert_eq!(models, ["small:latest", "large"]);
            let api = PromptApi {
                server: Server {
                    url,
                    key: "secret".into(),
                },
                model: models[0].clone(),
            };
            let input = serde_json::from_value(json!({"prompt":"fly", "images":[]})).unwrap();
            let worker = Worker::default();
            assert_eq!(
                generate_api(&worker, api, &input).await.unwrap(),
                "over the sea"
            );
            assert!(worker.task.lock().unwrap().is_none());
        });
        stub.join().unwrap();
    }

    #[test]
    fn external_errors_and_cancellation_release_worker() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let worker = std::sync::Arc::new(Worker::default());
        let cancel = worker.clone();
        let stub = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let (headers, _) = read_request(&mut stream);
            assert!(headers.starts_with("post /v1/chat/completions "));
            respond(
                &mut stream,
                "404 Not Found",
                json!({"error":{"message":"missing model"}}),
            );
            let (mut stream, _) = listener.accept().unwrap();
            read_request(&mut stream);
            cancel.stop();
            stream
                .set_read_timeout(Some(Duration::from_secs(3)))
                .unwrap();
            assert_eq!(stream.read(&mut [0]).unwrap(), 0);
        });
        tauri::async_runtime::block_on(async {
            let api = || PromptApi {
                server: Server {
                    url: url.clone(),
                    key: String::new(),
                },
                model: "example".into(),
            };
            let input = serde_json::from_value(json!({"prompt":"fly", "images":[]})).unwrap();
            let e = generate_api(&worker, api(), &input).await.unwrap_err();
            assert!(e.contains("404") && e.contains("missing model"));
            assert!(generate_api(&worker, api(), &input).await.is_err());
            assert!(worker.task.lock().unwrap().is_none());
        });
        stub.join().unwrap();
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
                    let (headers, _) = read_request(&mut stream);
                    assert!(headers.starts_with(&path.to_lowercase()));
                    assert!(headers.contains("authorization: bearer private"));
                    respond(&mut stream, "200 OK", result);
                }
            });
            let response = tauri::async_runtime::block_on(infer(
                || Ok(false),
                &Server {
                    url: base,
                    key: "private".into(),
                },
                "local",
                json!({}),
            ));
            if alias == "local" {
                assert_eq!(response.unwrap(), "fly");
            } else {
                assert!(response.unwrap_err().contains("verify the local VLM"));
            }
            stub.join().unwrap();
        }
    }
}
