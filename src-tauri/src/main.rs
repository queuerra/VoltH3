#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod files;
mod vlm;
use base64::engine::general_purpose::STANDARD;
use files::Files;
use reqwest::{Client, Method, Response, Url};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::HashSet,
    path::{Path, PathBuf},
    sync::Mutex,
    time::Duration,
};
use tauri::{AppHandle, Manager, State};
use tokio::{fs, io::AsyncWriteExt};

type Result<T> = std::result::Result<T, String>;
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
struct Backend {
    client: Client,
    selected: Mutex<HashSet<PathBuf>>,
}
#[derive(Deserialize)]
struct Server {
    url: String,
    key: String,
}

fn media_type(path: &Path) -> Option<&'static str> {
    Some(match path.extension()?.to_str()?.to_lowercase().as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "mp4" => "video/mp4",
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        "wav" => "audio/wav",
        "mp3" => "audio/mpeg",
        "flac" => "audio/flac",
        "ogg" => "audio/ogg",
        "safetensors" => "application/x-safetensors",
        _ => return None,
    })
}

const IMAGE_EXTS: &[&str] = &["png", "jpg", "jpeg", "webp", "bmp"];
const VIDEO_EXTS: &[&str] = &["mp4", "mov", "webm"];
const AUDIO_EXTS: &[&str] = &["wav", "mp3", "flac", "ogg"];

#[tauri::command]
async fn pick_refs(
    app: AppHandle,
    state: State<'_, Backend>,
    kind: String,
) -> Result<Vec<PathBuf>> {
    let extensions = match kind.as_str() {
        "image" => IMAGE_EXTS,
        "video" => VIDEO_EXTS,
        "audio" => AUDIO_EXTS,
        _ => return Err("Invalid reference type.".into()),
    };
    let files = rfd::AsyncFileDialog::new()
        .set_title(format!("Choose {kind} references"))
        .add_filter(&kind, extensions)
        .pick_files()
        .await
        .unwrap_or_default();
    let mut paths = Vec::new();
    for file in files {
        let path = file.path();
        if !media_type(path).is_some_and(|mime| mime.split('/').next() == Some(kind.as_str())) {
            return Err("The selected file does not match the requested media type.".into());
        }
        app.asset_protocol_scope().allow_file(path).map_err(err)?;
        paths.push(path.to_owned());
    }
    app.state::<Files>().remember_images(&paths)?;
    state
        .selected
        .lock()
        .map_err(err)?
        .extend(paths.iter().cloned());
    Ok(paths)
}

#[tauri::command]
async fn pick(app: AppHandle, state: State<'_, Backend>, kind: String) -> Result<Option<PathBuf>> {
    let dialog = rfd::AsyncFileDialog::new().set_title(format!("Choose {kind}"));
    let picked = match kind.as_str() {
        "folder" => dialog.pick_folder().await,
        "model" => {
            dialog
                .add_filter("Model", &["safetensors"])
                .pick_file()
                .await
        }
        "file" => dialog.pick_file().await,
        "image" => dialog.add_filter("Image", IMAGE_EXTS).pick_file().await,
        "media" => {
            dialog
                .add_filter(
                    "Media",
                    &[IMAGE_EXTS, VIDEO_EXTS, AUDIO_EXTS, &["safetensors"]].concat(),
                )
                .pick_file()
                .await
        }
        _ => return Err("Invalid file selection type.".into()),
    };
    let Some(file) = picked else { return Ok(None) };
    let path = file.path().to_owned();
    if kind == "media" || kind == "image" {
        let mime = media_type(&path).ok_or("Unsupported file format.")?;
        if !mime.starts_with("application/") {
            app.asset_protocol_scope().allow_file(&path).map_err(err)?;
        }
        app.state::<Files>()
            .remember_images(std::slice::from_ref(&path))?;
        state.selected.lock().map_err(err)?.insert(path.clone());
    }
    Ok(Some(path))
}

// Only files explicitly picked as media during this session may become uploads.
// Encode directly into the JSON body, without putting base64 data in WebView/IPC.
fn encode_body(value: &Value, allowed: &HashSet<PathBuf>, out: &mut Vec<u8>) -> Result<()> {
    match value {
        Value::Object(obj) if obj.contains_key("$upload") => {
            let path = Path::new(obj["$upload"].as_str().ok_or("Invalid file path.")?);
            if !allowed.contains(path) {
                return Err(format!("Select the file again: {}", path.display()));
            }
            let mime = media_type(path).ok_or("Unsupported file format.")?;
            let size = path.metadata().map_err(err)?.len();
            if size == 0
                || size > 192 * 1024 * 1024
                || out.len() as u64 + size.div_ceil(3) * 4 > 256 * 1024 * 1024
            {
                return Err(
                    "The file is empty or the request exceeds the 256 MiB upload limit.".into(),
                );
            }
            out.extend_from_slice(format!("\"data:{mime};base64,").as_bytes());
            let mut writer = base64::write::EncoderWriter::new(&mut *out, &STANDARD);
            std::io::copy(&mut std::fs::File::open(path).map_err(err)?, &mut writer)
                .map_err(err)?;
            writer.finish().map_err(err)?;
            drop(writer);
            let suffix = obj.get("suffix").and_then(Value::as_str).unwrap_or("");
            out.extend_from_slice(&serde_json::to_vec(suffix).map_err(err)?[1..]);
        }
        Value::Object(obj) => {
            out.push(b'{');
            for (n, (key, v)) in obj.iter().enumerate() {
                if n > 0 {
                    out.push(b',')
                };
                serde_json::to_writer(&mut *out, key).map_err(err)?;
                out.push(b':');
                encode_body(v, allowed, out)?;
            }
            out.push(b'}');
        }
        Value::Array(arr) => {
            out.push(b'[');
            for (n, v) in arr.iter().enumerate() {
                if n > 0 {
                    out.push(b',')
                };
                encode_body(v, allowed, out)?;
            }
            out.push(b']');
        }
        _ => serde_json::to_writer(out, value).map_err(err)?,
    }
    Ok(())
}

fn job_id(id: &str) -> Result<&str> {
    if !id.starts_with("vid_")
        || id.len() > 128
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err("Invalid job ID.".into());
    }
    Ok(id)
}
fn endpoint(base: &str, path: &str) -> Result<Url> {
    let mut url = Url::parse(base.trim()).map_err(err)?;
    if !matches!(url.scheme(), "http" | "https")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("Enter an HTTP or HTTPS server URL.".into());
    }
    url.set_path(&format!("{}{path}", url.path().trim_end_matches('/')));
    Ok(url)
}
async fn send(
    state: &Backend,
    server: &Server,
    method: Method,
    path: &str,
    data: Option<Value>,
) -> Result<Response> {
    let mut req = state.client.request(method, endpoint(&server.url, path)?);
    if !server.key.is_empty() {
        req = req.bearer_auth(&server.key);
    }
    if let Some(data) = data {
        let selected = state.selected.lock().map_err(err)?.clone();
        let bytes = tauri::async_runtime::spawn_blocking(move || -> Result<Vec<u8>> {
            let mut buf = vec![];
            encode_body(&data, &selected, &mut buf)?;
            Ok(buf)
        })
        .await
        .map_err(err)??;
        req = req.header("Content-Type", "application/json").body(bytes);
    }
    let res = req.send().await.map_err(|e| {
        format!("Cannot connect to tela. Check the URL and make sure the server is running. {e}")
    })?;
    let status = res.status();
    if !status.is_success() {
        let text = res.text().await.unwrap_or_default();
        let v = serde_json::from_str::<Value>(&text).unwrap_or(Value::Null);
        let message = v["error"]["message"].as_str().unwrap_or(&text);
        return Err(format!(
            "HTTP {status}: {}",
            message.chars().take(900).collect::<String>()
        ));
    }
    Ok(res)
}

async fn download(mut res: Response, dir: PathBuf, id: &str) -> Result<PathBuf> {
    fs::create_dir_all(&dir).await.map_err(err)?;
    let target = dir.join(format!("{}.mp4", job_id(id)?));
    let tmp = target.with_extension("part");
    let result = async {
        let mut file = fs::File::create(&tmp).await.map_err(err)?;
        let mut size = 0;
        while let Some(chunk) = res.chunk().await.map_err(err)? {
            file.write_all(&chunk).await.map_err(err)?;
            size += chunk.len();
        }
        if size == 0 {
            return Err("The downloaded video is empty.".to_string());
        }
        file.flush().await.map_err(err)?;
        drop(file);
        fs::rename(&tmp, &target).await.map_err(err)?;
        Ok(target)
    }
    .await;
    if result.is_err() {
        let _ = fs::remove_file(tmp).await;
    }
    result
}

fn videos(app: &AppHandle) -> Result<PathBuf> {
    Ok(app.path().app_local_data_dir().map_err(err)?.join("videos"))
}
#[tauri::command]
async fn api(
    app: AppHandle,
    state: State<'_, Backend>,
    server: Server,
    op: String,
    id: Option<String>,
    body: Option<Value>,
) -> Result<Value> {
    let job = || job_id(id.as_deref().unwrap_or_default());
    let (method, path) = match op.as_str() {
        "health" => (Method::GET, "/health".into()),
        "models" => (Method::GET, "/v1/models".into()),
        "free" => (Method::POST, "/free".into()),
        "create" => (Method::POST, "/v1/videos".into()),
        "remix" => (Method::POST, format!("/v1/videos/{}/remix", job()?)),
        "status" => (Method::GET, format!("/v1/videos/{}", job()?)),
        "cancel" => (Method::DELETE, format!("/v1/videos/{}", job()?)),
        "download" => (Method::GET, format!("/v1/videos/{}/content", job()?)),
        _ => return Err("Unsupported operation.".into()),
    };
    let res = send(&state, &server, method, &path, body).await?;
    if op == "download" {
        return Ok(json!(download(res, videos(&app)?, job()?).await?));
    }
    res.json().await.map_err(err)
}
#[tauri::command]
async fn export_video(app: AppHandle, id: String) -> Result<()> {
    let filename = format!("{}.mp4", job_id(&id)?);
    let source = videos(&app)?.join(&filename);
    if let Some(dest) = rfd::AsyncFileDialog::new()
        .set_title("Save video as")
        .set_file_name(filename)
        .add_filter("Video", &["mp4"])
        .save_file()
        .await
    {
        if dest.path() != source {
            fs::copy(source, dest.path()).await.map_err(err)?;
        }
    }
    Ok(())
}
fn main() {
    let client = Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(5))
        .read_timeout(Duration::from_secs(120))
        .build()
        .expect("HTTP client");
    tauri::Builder::default()
        .setup(|app| {
            app.manage(Files::load(app.handle())?);
            Ok(())
        })
        .manage(vlm::Worker::default())
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                window.state::<vlm::Worker>().stop();
            }
        })
        .manage(Backend {
            client,
            selected: Mutex::default(),
        })
        .invoke_handler(tauri::generate_handler![
            pick,
            pick_refs,
            api,
            export_video,
            files::vlm_files,
            vlm::vlm_models,
            vlm::generate_prompt,
            vlm::stop_vlm
        ])
        .run(tauri::generate_context!())
        .expect("VoltH3");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    #[test]
    fn selected_media_only() {
        let path = std::env::temp_dir().join(format!("volth-test-{}.png", std::process::id()));
        std::fs::write(&path, b"abcde").unwrap();
        let data = json!({"first-frame":{"$upload":path},"refs":[{"data":{"$upload":path}}],"prompt":"Test prompt"});
        assert!(encode_body(&data, &HashSet::new(), &mut vec![]).is_err());
        let mut bytes = vec![];
        encode_body(&data, &HashSet::from([path.clone()]), &mut bytes).unwrap();
        std::fs::remove_file(path).unwrap();
        let value: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(value["first-frame"], "data:image/png;base64,YWJjZGU=");
        assert_eq!(value["refs"][0]["data"], value["first-frame"]);
    }
    #[test]
    fn mixed_reference_uploads_preserve_order_and_modifiers() {
        let root = std::env::temp_dir().join(format!("volth-refs-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let paths = ["sheet.JPG", "guide.mp4", "voice.wav"].map(|name| root.join(name));
        for path in &paths {
            std::fs::write(path, b"abc").unwrap();
        }
        let data = json!({"refs":[
            {"data":{"$upload":paths[0]},"prompt_only":true,"window":"0..1"},
            {"data":{"$upload":paths[1]},"size":"0.23mp"},
            {"data":{"$upload":paths[2]}}
        ]});
        let mut allowed = HashSet::from([paths[0].clone(), paths[1].clone()]);
        assert!(encode_body(&data, &allowed, &mut vec![]).is_err());
        allowed.insert(paths[2].clone());
        let mut bytes = vec![];
        encode_body(&data, &allowed, &mut bytes).unwrap();
        for path in paths {
            std::fs::remove_file(path).unwrap();
        }
        std::fs::remove_dir(root).unwrap();
        let body: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(
            body,
            json!({"refs":[
                {"data":"data:image/jpeg;base64,YWJj","prompt_only":true,"window":"0..1"},
                {"data":"data:video/mp4;base64,YWJj","size":"0.23mp"},
                {"data":"data:audio/wav;base64,YWJj"}
            ]})
        );
    }
    #[test]
    fn restricted_routes() {
        assert!(job_id("vid_../x").is_err());
        assert!(job_id("vid_4_0123").is_ok());
        assert!(endpoint("file:///C:/", "/health").is_err());
        assert_eq!(
            endpoint("http://localhost:8765/gpu/", "/health")
                .unwrap()
                .as_str(),
            "http://localhost:8765/gpu/health"
        );
    }
    #[test]
    fn authenticated_stream_download() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let server = Server {
            url: format!("http://{}", listener.local_addr().unwrap()),
            key: "example".into(),
        };
        let worker = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buf = [0; 1024];
            let n = stream.read(&mut buf).unwrap();
            let h = String::from_utf8_lossy(&buf[..n]).to_lowercase();
            assert!(h.contains("authorization: bearer example"));
            assert!(h.starts_with("get /v1/videos/vid_mock/content "));
            stream
                .write_all(
                    b"HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\nContent-Length: 5\r\n\r\nhello",
                )
                .unwrap();
        });
        tauri::async_runtime::block_on(async {
            let state = Backend {
                client: Client::builder().no_proxy().build().unwrap(),
                selected: Mutex::default(),
            };
            let response = send(
                &state,
                &server,
                Method::GET,
                "/v1/videos/vid_mock/content",
                None,
            )
            .await
            .unwrap();
            let dir = std::env::temp_dir().join(format!("volth3-test-{}", std::process::id()));
            let target = download(response, dir.clone(), "vid_mock").await.unwrap();
            assert_eq!(fs::read(&target).await.unwrap(), b"hello");
            assert!(!target.with_extension("part").exists());
            fs::remove_file(target).await.unwrap();
            fs::remove_dir(dir).await.unwrap();
        });
        worker.join().unwrap();
    }
}
