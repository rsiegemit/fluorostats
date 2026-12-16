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

/// Out of the way, still running. On macOS the whole app is hidden, as ⌘H hides it: the next
/// app comes forward, and the Dock icon, ⌘Tab or the notification when the run ends
/// (finished.rs) brings the window back. Elsewhere the window is minimised (a hidden one
/// could not be found again).
fn to_background(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    let _ = app.run_on_main_thread(|| {
        if let Some(mtm) = objc2::MainThreadMarker::new() {
            objc2_app_kit::NSApplication::sharedApplication(mtm).hide(None);
        }
    });
    #[cfg(not(target_os = "macos"))]
    if let Some(window) = app.get_webview_window(crate::MAIN_WINDOW) {
        let _ = window.minimize();
    }
}

fn ask(app: &AppHandle) {
    let next = app.clone();
    let mut dialog = app
        .dialog()
        // the running build's own name ("FluoroStats Dev" in a development build), so a tester knows which quits
        .message(format!(
            "An analysis is still running. Keep it running in the background, or stop it and quit {}?",
            app.package_info().name
        ))
        .title("An analysis is running")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::YesNoCancelCustom(
            KEEP.into(),
            STOP.into(),
            CANCEL.into(),
        ));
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

/// What a request to close or quit does: go ahead, or ask first.
#[derive(Debug, PartialEq, Eq)]
pub enum Decision {
    Proceed,
    Ask,
}

/// Ask only while an analysis runs, and not again once the user chose Stop and Quit.
pub fn decide(busy: bool, quitting: bool) -> Decision {
    if busy && !quitting {
        Decision::Ask
    } else {
        Decision::Proceed
    }
}

impl Engine {
    pub fn decision(&self) -> Decision {
        decide(
            self.busy.load(Ordering::SeqCst),
            self.quitting.load(Ordering::SeqCst),
        )
    }

    /// The engine stopped or is restarting: whatever ran in it ran no more, and the
    /// interface that reported it is gone, so nothing holds quitting back.
    pub fn ended(&self) {
        self.busy.store(false, Ordering::SeqCst);
    }
}

fn busy(app: &AppHandle) -> bool {
    app.state::<Engine>().decision() == Decision::Ask
}

/// macOS sends ⌘Q, the app menu's and the Dock's Quit, and AppleScript's `quit` to the
/// app delegate's `applicationShouldTerminate:`, which tao does not implement, so they
/// would skip the question. Added here: quit at once when nothing runs, else ask.
#[cfg(target_os = "macos")]
pub fn route_quit(app: &AppHandle) {
    use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
    use objc2::{sel, MainThreadMarker};
    use objc2_app_kit::NSApplication;
    use std::sync::OnceLock;

    static APP: OnceLock<AppHandle> = OnceLock::new();
    /// NSApplicationTerminateReply: NSTerminateCancel, NSTerminateNow.
    const CANCEL: usize = 0;
    const NOW: usize = 1;

    extern "C-unwind" fn should_terminate(_: *mut AnyObject, _: Sel, _: *mut AnyObject) -> usize {
        match APP.get() {
            Some(app) if busy(app) => {
                ask(app);
                CANCEL
            }
            _ => NOW,
        }
    }

    let _ = APP.set(app.clone());
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let Some(delegate) = NSApplication::sharedApplication(mtm).delegate() else {
        return;
    };
    // SAFETY: the delegate is a live object; the method added has the selector's
    // signature (NSApplicationTerminateReply, an NSUInteger, from id self, SEL, id sender).
    unsafe {
        let object: *const AnyObject = (&*delegate as *const _ as *const AnyObject).cast();
        let class = objc2::ffi::object_getClass(object) as *mut AnyClass;
        let imp: Imp = std::mem::transmute(
            should_terminate as extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject) -> usize,
        );
        objc2::ffi::class_addMethod(
            class,
            sel!(applicationShouldTerminate:),
            imp,
            c"Q@:@".as_ptr(),
        );
    }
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quitting_asks_only_while_an_analysis_runs() {
        assert_eq!(decide(false, false), Decision::Proceed);
        assert_eq!(decide(true, false), Decision::Ask);
        // once the user chose Stop and Quit, the way out is not asked about again
        assert_eq!(decide(true, true), Decision::Proceed);
        assert_eq!(decide(false, true), Decision::Proceed);
    }

    #[test]
    fn an_engine_that_ends_or_restarts_leaves_nothing_running() {
        let engine = Engine::default();
        engine.busy.store(true, Ordering::SeqCst);
        engine.ended();
        assert!(!engine.busy.load(Ordering::SeqCst));
        assert_eq!(engine.decision(), Decision::Proceed);
        engine.busy.store(true, Ordering::SeqCst);
        assert_eq!(engine.decision(), Decision::Ask);
    }
}
