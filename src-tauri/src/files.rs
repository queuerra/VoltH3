//! Only native pickers can add paths. Never restore upload permission from disk.
use crate::{Result, err, media_type};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{AppHandle, Manager};

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct ModelFiles {
    pub runtime: PathBuf,
    pub model: PathBuf,
    pub projector: PathBuf,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    images: Vec<PathBuf>,
    vlm: ModelFiles,
}

pub struct Files {
    path: PathBuf,
    saved: Mutex<Saved>,
}

fn image(path: &Path) -> bool {
    path.is_absolute() && media_type(path).is_some_and(|m| m.starts_with("image/"))
}

impl Files {
    pub fn load(app: &AppHandle) -> tauri::Result<Self> {
        let path = app.path().app_local_data_dir()?.join("selections.json");
        let saved = Self::read(&path);
        let scope = app.asset_protocol_scope();
        for path in saved.images.iter().filter(|p| image(p)) {
            let _ = scope.allow_file(path);
        }
        Ok(Self {
            path,
            saved: Mutex::new(saved),
        })
    }

    fn read(path: &Path) -> Saved {
        fs::read(path)
            .ok()
            .and_then(|data| serde_json::from_slice(&data).ok())
            .unwrap_or_default()
    }

    fn update(&self, change: impl FnOnce(&mut Saved)) -> Result<()> {
        let mut saved = self.saved.lock().map_err(err)?;
        change(&mut saved);
        fs::create_dir_all(self.path.parent().unwrap()).map_err(err)?;
        let tmp = self.path.with_extension("tmp");
        fs::write(&tmp, serde_json::to_vec(&*saved).map_err(err)?).map_err(err)?;
        fs::rename(tmp, &self.path).map_err(err)
    }

    pub fn remember_images(&self, paths: &[PathBuf]) -> Result<()> {
        if !paths.iter().any(|p| image(p)) {
            return Ok(());
        }
        self.update(|saved| {
            for path in paths.iter().filter(|p| image(p)) {
                saved.images.retain(|p| p != path);
                saved.images.push(path.clone());
            }
            // Bound the number of restored file grants, including old history.
            saved.images.drain(..saved.images.len().saturating_sub(256));
        })
    }

    pub fn model_files(&self) -> Result<ModelFiles> {
        Ok(self.saved.lock().map_err(err)?.vlm.clone())
    }
}

#[tauri::command]
pub async fn vlm_files(files: tauri::State<'_, Files>, pick: Option<String>) -> Result<ModelFiles> {
    if let Some(kind) = pick {
        let dialog = rfd::AsyncFileDialog::new().set_title(format!("Choose VLM {kind}"));
        let dialog = match kind.as_str() {
            "runtime" => dialog.add_filter("llama-server.exe", &["exe"]),
            "model" | "projector" => dialog.add_filter("GGUF", &["gguf"]),
            _ => return Err("Invalid file selection type.".into()),
        };
        if let Some(file) = dialog.pick_file().await {
            let path = file.path().to_owned();
            validate(&kind, &path)?;
            files.update(|saved| match kind.as_str() {
                "runtime" => saved.vlm.runtime = path,
                "model" => saved.vlm.model = path,
                _ => saved.vlm.projector = path,
            })?;
        }
    }
    files.model_files()
}

pub fn validate(kind: &str, path: &Path) -> Result<()> {
    let (part, expected) = if kind == "runtime" {
        (path.file_name(), "llama-server.exe")
    } else {
        (path.extension(), "gguf")
    };
    if !path.is_absolute()
        || !part.is_some_and(|s| s.eq_ignore_ascii_case(expected))
        || !path.is_file()
    {
        return Err(format!(
            "Select the {expected} file again: {}",
            path.display()
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    #[test]
    fn restart_restores_only_native_image_grants_and_model_choices() {
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        let path = dir.join("selections.json");
        let files = Files {
            path: path.clone(),
            saved: Mutex::default(),
        };
        let first = dir.join("opening-🌅.jpg");
        let last = dir.join("closing.PNG");
        files
            .remember_images(&[
                first.clone(),
                dir.join("movie.mp4"),
                dir.join("a.gguf"),
                PathBuf::from("relative.png"),
            ])
            .unwrap();
        files
            .remember_images(&[first.clone(), last.clone()])
            .unwrap();
        files
            .update(|saved| saved.vlm.model = dir.join("a.gguf"))
            .unwrap();
        drop(files);
        let restored = Files::read(&path);
        assert_eq!(restored.images, [first, last]);
        assert_eq!(restored.vlm.model, dir.join("a.gguf"));
        assert!(!image(&dir.join("evil.jpg.exe")));
        assert!(validate("runtime", &path).is_err());
        fs::remove_dir_all(dir).unwrap();
    }
}
