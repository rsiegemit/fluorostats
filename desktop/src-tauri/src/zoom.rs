// The window's zoom: View ▸ Actual Size, Zoom In and Zoom Out (⌘0, ⌘+ or ⌘=, ⌘−). A
// webview has no browser zoom of its own, so without these the app could not enlarge its
// text (WCAG 1.4.4). The level is kept beside the window-state plugin's file, so the
// window reopens at the zoom it was left at; the interface lays itself out for any width
// down to 320 CSS px, the minimum window at the top level.

use std::path::PathBuf;
use std::sync::Mutex;

use tauri::{AppHandle, Manager, State};

/// The levels Zoom In and Zoom Out step through, as browsers step them; 1 is actual size.
const LEVELS: [f64; 12] = [
    0.5, 0.67, 0.75, 0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 2.0, 2.5, 3.0,
];
/// The file, in the app's config folder (where the window-state plugin keeps the window's), holding the level.
const ZOOM_FILE: &str = ".zoom";

/// The window's zoom level now.
pub struct Zoom(Mutex<f64>);

impl Default for Zoom {
    fn default() -> Self {
        Zoom(Mutex::new(1.0))
    }
}

/// The steps the interface sends (desktop/shell.env).
const IN: &str = env!("ZOOM_IN");
const OUT: &str = env!("ZOOM_OUT");
const RESET: &str = env!("ZOOM_RESET");

/// The level after `step` (IN, OUT or RESET) from `level`: the next level up or
/// down the ladder (staying at either end), or actual size.
pub fn stepped(level: f64, step: &str) -> Result<f64, String> {
    match step {
        RESET => Ok(1.0),
        IN => Ok(LEVELS
            .iter()
            .copied()
            .find(|&l| l > level + 1e-6)
            .unwrap_or(LEVELS[LEVELS.len() - 1])),
        OUT => Ok(LEVELS
            .iter()
            .rev()
            .copied()
            .find(|&l| l < level - 1e-6)
            .unwrap_or(LEVELS[0])),
        other => Err(format!("no zoom step {other:?}: {IN}, {OUT} or {RESET}")),
    }
}

/// A level read back from the file: one on the ladder, else actual size (a missing,
/// unreadable or edited file never opens the window at an unusable zoom).
pub fn parse(text: &str) -> f64 {
    text.trim()
        .parse::<f64>()
        .ok()
        .filter(|v| LEVELS.iter().any(|l| (l - v).abs() < 1e-6))
        .unwrap_or(1.0)
}

fn file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join(ZOOM_FILE))
}

fn apply(app: &AppHandle, level: f64) {
    if let Some(window) = app.get_webview_window(crate::MAIN_WINDOW) {
        let _ = window.set_zoom(level);
    }
}

/// Open the window at the zoom it was left at.
pub fn restore(app: &AppHandle) {
    let level = file(app)
        .and_then(|p| std::fs::read_to_string(p).ok())
        .map_or(1.0, |t| parse(&t));
    *app.state::<Zoom>().0.lock().unwrap() = level;
    if level != 1.0 {
        apply(app, level);
    }
}

/// Zoom the window in, out or back to actual size; remembers the level and returns it.
#[tauri::command]
pub fn zoom_window(app: AppHandle, zoom: State<'_, Zoom>, step: String) -> Result<f64, String> {
    let level = {
        let mut now = zoom.0.lock().unwrap();
        *now = stepped(*now, &step)?;
        *now
    };
    apply(&app, level);
    if let Some(path) = file(&app) {
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let _ = std::fs::write(path, level.to_string());
    }
    Ok(level)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zooming_steps_the_ladder_and_stays_at_its_ends() {
        assert_eq!(stepped(1.0, IN), Ok(1.1));
        assert_eq!(stepped(1.0, OUT), Ok(0.9));
        assert_eq!(stepped(2.5, RESET), Ok(1.0));
        assert_eq!(stepped(3.0, IN), Ok(3.0));
        assert_eq!(stepped(0.5, OUT), Ok(0.5));
        // past 200 %, so the interface's 400 % reflow is reachable from the menu's 300 %
        let mut level = 1.0;
        for _ in 0..20 {
            level = stepped(level, IN).unwrap();
        }
        assert_eq!(level, 3.0);
        assert!(stepped(1.0, "sideways").is_err());
    }

    #[test]
    fn a_saved_level_off_the_ladder_opens_at_actual_size() {
        assert_eq!(parse("1.5\n"), 1.5);
        assert_eq!(parse("7"), 1.0);
        assert_eq!(parse("big"), 1.0);
        assert_eq!(parse(""), 1.0);
    }
}
