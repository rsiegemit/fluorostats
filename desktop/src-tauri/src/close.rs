// Closing the window or quitting while an analysis runs: ask whether to keep it running
// in the background (the window goes away, the engine stays) or to stop it and quit.
// The interface tells the shell whether an analysis is running (`set_busy`), so the
// question is asked here, natively, even if the page itself is not responding.

use std::sync::atomic::Ordering;

use tauri::{AppHandle, CloseRequestApi, ExitRequestApi, Manager, State};
use tauri_plugin_dialog::{
    DialogExt, MessageDialogButtons, MessageDialogKind, MessageDialogResult,
};

use crate::engine::Engine;

const KEEP: &str = "Keep Running";
const STOP: &str = "Stop and Quit";
const CANCEL: &str = "Cancel";

#[tauri::command]
pub fn set_busy(engine: State<'_, Engine>, busy: bool) {
    engine.busy.store(busy, Ordering::SeqCst);
}

pub fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(crate::MAIN_WINDOW) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Out of the way, still running: hidden on macOS (the Dock icon brings it back),
/// minimised elsewhere (where a hidden window could not be found again).
fn to_background(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(crate::MAIN_WINDOW) {
        let _ = if cfg!(target_os = "macos") {
            window.hide()
        } else {
            window.minimize()
        };
    }
}

fn ask(app: &AppHandle) {
    let next = app.clone();
    let mut dialog = app
        .dialog()
        .message("An analysis is still running. Keep it running in the background, or stop it and quit FluoroStats?")
        .title("An analysis is running")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::YesNoCancelCustom(KEEP.into(), STOP.into(), CANCEL.into()));
    if let Some(window) = app.get_webview_window(crate::MAIN_WINDOW) {
        dialog = dialog.parent(&window);
    }
    dialog.show_with_result(move |choice| match choice {
        MessageDialogResult::Custom(c) if c == KEEP => to_background(&next),
        MessageDialogResult::Custom(c) if c == STOP => {
            next.state::<Engine>()
                .quitting
                .store(true, Ordering::SeqCst);
            next.exit(0);
        }
        _ => {}
    });
}

fn busy(app: &AppHandle) -> bool {
    let engine = app.state::<Engine>();
    engine.busy.load(Ordering::SeqCst) && !engine.quitting.load(Ordering::SeqCst)
}

/// The window's close button or ⌘W. With nothing running the app quits (it is one window).
pub fn on_close_requested(app: &AppHandle, api: &CloseRequestApi) {
    if busy(app) {
        api.prevent_close();
        ask(app);
    }
}

/// ⌘Q, the Dock's Quit, or the last window closing.
pub fn on_exit_requested(app: &AppHandle, api: &ExitRequestApi) {
    if busy(app) {
        api.prevent_exit();
        ask(app);
    }
}
