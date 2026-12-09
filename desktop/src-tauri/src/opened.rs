// Paths the system asks the app to open: Finder's Open With, a drop on the Dock icon,
// `open -a FluoroStats <path>` (macOS sends these as an "opened" event), or a second
// launch with paths on its command line (the single-instance plugin hands its arguments
// to this first instance). They wait here until the interface takes them, so a path
// that arrives before the engine is ready is not lost; the interface is told when more
// arrive (`OPEN_PATHS_EVENT`) and takes them with `take_opened`.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, State, Url};

/// Tells the interface that paths are waiting (gui/src/lib/host/tauri.ts listens for it).
const OPEN_PATHS_EVENT: &str = "open-paths";

#[derive(Default)]
pub struct Opened(Mutex<Vec<String>>);

/// Keep `paths` for the interface and tell it they are there.
pub fn receive(app: &AppHandle, paths: Vec<PathBuf>) {
    if paths.is_empty() {
        return;
    }
    app.state::<Opened>()
        .0
        .lock()
        .unwrap()
        .extend(paths.iter().map(|p| p.display().to_string()));
    if let Some(window) = app.get_webview_window(crate::MAIN_WINDOW) {
        let _ = window.emit(OPEN_PATHS_EVENT, ());
    }
}

/// The files and folders among macOS's opened URLs (a folder's URL ends in "/"; its path does not).
pub fn from_urls(urls: &[Url]) -> Vec<PathBuf> {
    urls.iter()
        .filter_map(|u| u.to_file_path().ok())
        .map(|p| p.components().collect())
        .collect()
}

/// The paths among a second launch's arguments (not its program, not options), made
/// absolute against the folder it was started in; only those that exist.
pub fn from_args(args: &[String], cwd: &str) -> Vec<PathBuf> {
    args.iter()
        .skip(1)
        .filter(|a| !a.starts_with('-'))
        .map(|a| Path::new(cwd).join(a))
        .filter(|p| p.exists())
        .collect()
}

/// The paths waiting to be opened, oldest first; taking them empties the list.
#[tauri::command]
pub fn take_opened(opened: State<'_, Opened>) -> Vec<String> {
    std::mem::take(&mut *opened.0.lock().unwrap())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn args_keep_existing_paths_only() {
        let dir = std::env::temp_dir();
        let cwd = dir.display().to_string();
        let args = vec![
            "fluorostats".to_string(),
            "--flag".to_string(),
            ".".to_string(),
            "no-such-file-here".to_string(),
        ];
        assert_eq!(from_args(&args, &cwd), vec![dir.join(".")]);
    }

    #[test]
    fn urls_keep_files_only() {
        let urls = vec![
            Url::parse("file:///tmp/a%20b.oib").unwrap(),
            Url::parse("https://example.org/x").unwrap(),
            Url::parse("file:///tmp/Gels/").unwrap(),
        ];
        assert_eq!(
            from_urls(&urls),
            vec![PathBuf::from("/tmp/a b.oib"), PathBuf::from("/tmp/Gels")]
        );
        assert_eq!(from_urls(&urls)[1].display().to_string(), "/tmp/Gels");
    }
}
