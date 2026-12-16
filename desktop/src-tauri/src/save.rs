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

/// Header carrying the folders of data the interface knows of: percent-encoded paths joined
/// by commas, since a header value may hold no newline (`gui/src/lib/host/dataFolders.ts`).
const DATA_HEADER: &str = "x-data-folders";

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

/// The data folders the interface sends in `DATA_HEADER`: percent-encoded paths joined by commas.
fn data_folders(header: Option<&str>) -> Vec<PathBuf> {
    header
        .unwrap_or_default()
        .split(',')
        .map(|l| percent_decode_str(l).decode_utf8_lossy().into_owned())
        .filter(|p| !p.trim().is_empty())
        .map(PathBuf::from)
        .collect()
}

/// The data folder `path` is, or lies in, if any (component by component: "/a/Gel 2" is
/// not inside "/a/Gel").
fn data_folder_holding<'a>(path: &Path, data: &'a [PathBuf]) -> Option<&'a PathBuf> {
    data.iter().find(|d| path.starts_with(d))
}

/// The Save dialog for `name`, in `start`, over the main window.
fn save_dialog(
    app: &AppHandle,
    name: &str,
    start: Option<PathBuf>,
) -> tauri_plugin_dialog::FileDialogBuilder<tauri::Wry> {
    let mut dialog = app.dialog().file().set_file_name(name);
    if let Some(ext) = Path::new(name).extension().and_then(|e| e.to_str()) {
        dialog = dialog.add_filter(ext.to_uppercase(), &[ext]);
    }
    if let Some(window) = app.get_webview_window(crate::MAIN_WINDOW) {
        dialog = dialog.set_parent(&window);
    }
    match start {
        Some(folder) => dialog.set_directory(folder),
        None => dialog,
    }
}

/// Whether the user still wants `file` saved inside `folder`, a folder of their data
/// (asked once, as the server asks before a run writes into the data).
fn confirm_into_data(app: &AppHandle, file: &Path, folder: &Path) -> bool {
    let name = |p: &Path| {
        p.file_name().map_or_else(
            || p.display().to_string(),
            |n| n.to_string_lossy().into_owned(),
        )
    };
    let mut ask = app
        .dialog()
        .message(format!(
            "“{}” would be saved inside “{}”, a folder your data is in. {} never writes into your data without asking.",
            name(file),
            name(folder),
            env!("APP_NAME")
        ))
        .title("Save into your data?")
        .kind(tauri_plugin_dialog::MessageDialogKind::Warning)
        .buttons(tauri_plugin_dialog::MessageDialogButtons::OkCancelCustom(
            "Save Here".into(),
            "Choose Another Folder…".into(),
        ));
    if let Some(window) = app.get_webview_window(crate::MAIN_WINDOW) {
        ask = ask.parent(&window);
    }
    ask.blocking_show()
}

/// Show the Save dialog for `x-file-name` and write the request's raw body there.
/// A place inside one of the `x-data-folders` is asked about first ("Choose Another
/// Folder…" shows the dialog again where it first opened: the last save's folder, else
/// Documents), and is never kept as the next save's start. Returns the chosen path, or `None` when the user cancelled.
#[tauri::command]
pub async fn save_file(
    app: AppHandle,
    last: State<'_, LastSaved>,
    request: Request<'_>,
) -> Result<Option<String>, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected the file's bytes".into());
    };
    let header = |h: &str| request.headers().get(h).and_then(|v| v.to_str().ok());
    let name = header(NAME_HEADER)
        .map(|v| percent_decode_str(v).decode_utf8_lossy().into_owned())
        .unwrap_or_default();
    let data_in = data_folders(header(DATA_HEADER));
    let data = app.path().app_data_dir().ok();
    let remembered = last.0.lock().unwrap().clone();
    let remembered = remembered.or_else(|| data.as_deref().and_then(kept_folder));
    let fallback = app
        .path()
        .document_dir()
        .or_else(|_| app.path().home_dir())
        .ok();
    // a remembered folder that is data now is no place to start
    let remembered = remembered.filter(|f| data_folder_holding(f, &data_in).is_none());
    let start = start_folder(remembered, fallback);
    let (path, into_data) = loop {
        let Some(chosen) = save_dialog(&app, &name, start.clone()).blocking_save_file() else {
            return Ok(None);
        };
        let path = chosen.into_path().map_err(|e| e.to_string())?;
        match data_folder_holding(&path, &data_in) {
            None => break (path, false),
            Some(folder) if confirm_into_data(&app, &path, folder) => break (path, true),
            // asked again where it first opened, never in Documents after a save elsewhere (r13 desktop L2)
            Some(_) => continue,
        }
    };
    std::fs::write(&path, bytes).map_err(|e| format!("could not save {}: {e}", path.display()))?;
    if !into_data {
        let saved_in = folder_of(&path);
        if let (Some(dir), Some(folder)) = (&data, &saved_in) {
            keep_folder(dir, folder);
        }
        *last.0.lock().unwrap() = saved_in;
    }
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
    fn a_save_into_a_data_folder_is_found_by_whole_folders() {
        let data = data_folders(Some("%2Fdata%2FGel%20study,,%2Fdata%2FGr%C3%B6%C3%9Fe%2Ca"));
        assert_eq!(
            data,
            vec![
                PathBuf::from("/data/Gel study"),
                PathBuf::from("/data/Größe,a")
            ]
        );
        let inside = Path::new("/data/Gel study/figures/plot.png");
        assert_eq!(data_folder_holding(inside, &data), Some(&data[0]));
        // a folder that only starts with the same letters is another folder
        assert_eq!(
            data_folder_holding(Path::new("/data/Gel study 2/plot.png"), &data),
            None
        );
        assert_eq!(data_folders(None), Vec::<PathBuf>::new());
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
