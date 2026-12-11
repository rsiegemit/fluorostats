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

/// The folder the last save went to: the next Save dialog opens there, never in the data
/// folder the last Open dialog showed (macOS shares one remembered folder between them).
#[derive(Default)]
pub struct LastSaved(Mutex<Option<PathBuf>>);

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
    let start = last.0.lock().unwrap().clone();
    if let Some(folder) = start {
        dialog = dialog.set_directory(folder);
    }
    let Some(chosen) = dialog.blocking_save_file() else {
        return Ok(None);
    };
    let path = chosen.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, bytes).map_err(|e| format!("could not save {}: {e}", path.display()))?;
    *last.0.lock().unwrap() = folder_of(&path);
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
}
