// Saving a file the interface made (a figure, a table, a run's .zip): the native Save
// dialog, then the bytes written where the user chose. The page never names a path
// itself, so it can write only where the user pointed the dialog.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use percent_encoding::percent_decode_str;
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

/// Header carrying the suggested file name, percent-encoded (`encodeURIComponent`).
const NAME_HEADER: &str = "x-file-name";

/// The file in the app's data folder keeping the last save's folder for the next launch.
const KEPT_FILE: &str = "last-save-folder.txt";

/// The folder the last save went to: the next Save dialog opens there, never in the data
/// folder the last Open dialog showed (macOS shares one remembered folder between them).
/// Kept across launches in `KEPT_FILE`.
#[derive(Default)]
pub struct LastSaved(Mutex<Option<PathBuf>>);

/// The folder kept in `dir` by an earlier launch's last save, if any.
fn kept_folder(dir: &Path) -> Option<PathBuf> {
    let text = std::fs::read_to_string(dir.join(KEPT_FILE)).ok()?;
    let folder = text.trim_end_matches(['\n', '\r']);
    (!folder.is_empty()).then(|| PathBuf::from(folder))
}

/// Keep `folder` in `dir` for the next launch; a failure only loses the memory.
fn keep_folder(dir: &Path, folder: &Path) {
    let _ = std::fs::create_dir_all(dir)
        .and_then(|()| std::fs::write(dir.join(KEPT_FILE), folder.to_string_lossy().as_bytes()));
}

/// Where the Save dialog opens: the last save's folder while it is still there, else
/// `fallback` (the Documents folder); never left to the system, which would open the
/// folder the last Open dialog showed: the raw data.
fn start_folder(last: Option<PathBuf>, fallback: Option<PathBuf>) -> Option<PathBuf> {
    last.filter(|p| p.is_dir()).or(fallback)
}

/// The folder a saved file is in, to open the next Save dialog in.
fn folder_of(saved: &Path) -> Option<PathBuf> {
    saved
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .map(Path::to_path_buf)
}

/// Show the Save dialog for `x-file-name` and write the request's raw body there.
/// Returns the chosen path, or `None` when the user cancelled.
#[tauri::command]
pub async fn save_file(
    app: AppHandle,
    last: State<'_, LastSaved>,
    request: Request<'_>,
) -> Result<Option<String>, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected the file's bytes".into());
    };
    let name = request
        .headers()
        .get(NAME_HEADER)
        .and_then(|v| v.to_str().ok())
        .map(|v| percent_decode_str(v).decode_utf8_lossy().into_owned())
        .unwrap_or_default();
    let mut dialog = app.dialog().file().set_file_name(&name);
    if let Some(ext) = Path::new(&name).extension().and_then(|e| e.to_str()) {
        dialog = dialog.add_filter(ext.to_uppercase(), &[ext]);
    }
    if let Some(window) = app.get_webview_window(crate::MAIN_WINDOW) {
        dialog = dialog.set_parent(&window);
    }
    let data = app.path().app_data_dir().ok();
    let remembered = last.0.lock().unwrap().clone();
    let remembered = remembered.or_else(|| data.as_deref().and_then(kept_folder));
    let fallback = app
        .path()
        .document_dir()
        .or_else(|_| app.path().home_dir())
        .ok();
    if let Some(folder) = start_folder(remembered, fallback) {
        dialog = dialog.set_directory(folder);
    }
    let Some(chosen) = dialog.blocking_save_file() else {
        return Ok(None);
    };
    let path = chosen.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, bytes).map_err(|e| format!("could not save {}: {e}", path.display()))?;
    let saved_in = folder_of(&path);
    if let (Some(dir), Some(folder)) = (&data, &saved_in) {
        keep_folder(dir, folder);
    }
    *last.0.lock().unwrap() = saved_in;
    Ok(Some(path.display().to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_next_save_opens_in_the_folder_of_the_last() {
        assert_eq!(
            folder_of(Path::new("/Users/a/figures/plot.png")),
            Some(PathBuf::from("/Users/a/figures"))
        );
        assert_eq!(folder_of(Path::new("plot.png")), None);
    }

    #[test]
    fn the_first_save_after_launch_opens_in_the_last_launchs_folder_else_documents() {
        let dir = std::env::temp_dir().join(format!("fluorostats-save-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let app_data = dir.join("app data");
        let figures = dir.join("figures");
        std::fs::create_dir_all(&figures).unwrap();
        let documents = Some(PathBuf::from("/Users/a/Documents"));
        // nothing saved yet: Documents, never the folder the last Open dialog showed
        assert_eq!(kept_folder(&app_data), None);
        assert_eq!(start_folder(None, documents.clone()), documents);
        // a save is kept for the next launch, in a data folder made for it
        keep_folder(&app_data, &figures);
        assert_eq!(kept_folder(&app_data), Some(figures.clone()));
        assert_eq!(
            start_folder(kept_folder(&app_data), documents.clone()),
            Some(figures.clone())
        );
        // a kept folder gone since: Documents again
        std::fs::remove_dir_all(&figures).unwrap();
        assert_eq!(
            start_folder(kept_folder(&app_data), documents.clone()),
            documents
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
