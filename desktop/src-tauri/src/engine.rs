// The engine: the bundled `fluorostats-server` sidecar. It binds 127.0.0.1 on a free
// port and prints one line, `{"port": …, "token": …}`, when it is ready; the window
// then opens `http://127.0.0.1:<port>/?token=…`, which sets the launch cookie and
// redirects to the interface. A line "stop" on its stdin (or stdin closing) makes it
// cancel running analyses and exit; so does SIGTERM or SIGHUP. It runs in its own
// process group, which the shell stops whole on every way out: quitting, a failed
// stop, and the app itself being terminated (`forward_termination`).

use std::sync::atomic::{AtomicBool, AtomicI32, AtomicU16, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

use serde::Deserialize;
use tauri::path::BaseDirectory;
use tauri::webview::{PageLoadEvent, PageLoadPayload};
use tauri::{AppHandle, Manager, Url};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_shell::process::{Command, CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

/// How long a stopping engine may take to cancel its analyses before it is killed.
const STOP_GRACE: Duration = Duration::from_secs(5);
/// The only host the engine binds and the window may load it from.
const LOOPBACK: &str = "127.0.0.1";
/// The engine's executable among the app's resources (desktop/shell.env, read by build.rs).
const ENGINE_BIN: &str = concat!(env!("ENGINE_DIR"), "/", env!("ENGINE_NAME"));
/// The splash page's states, its URL fragment (desktop/shell.env, shared with splash.js).
const SPLASH_STARTING: &str = env!("SPLASH_STARTING");
const SPLASH_STOPPED: &str = env!("SPLASH_STOPPED");
/// The engine's own folder for its jobs and remembered state, when set (the engine reads
/// it); debug builds use the shell's app-data folder, so they never touch a user's session.
const DATA_DIR_ENV: &str = env!("DATA_DIR_ENV");
/// The engine's lasting cache folder, which it reads (desktop/shell.env).
const CACHE_ENV: &str = env!("CACHE_ENV");
/// The line on the engine's stdin that stops it (desktop/shell.env).
const STOP_LINE: &str = concat!(env!("STOP_LINE"), "\n");
/// The splash page's query parameter saying why the engine stopped (desktop/shell.env).
const SPLASH_WHY: &str = env!("SPLASH_WHY");

/// The running engine's process group (its pid), 0 when there is none: read by the
/// signal handler, which may not take locks.
static ENGINE_GROUP: AtomicI32 = AtomicI32::new(0);

#[derive(Default)]
pub struct Engine {
    /// The engine's port once it is ready (0 before).
    pub port: Arc<AtomicU16>,
    child: Mutex<Option<CommandChild>>,
    /// Whether the interface reports an analysis running (see `close::set_busy`).
    pub busy: AtomicBool,
    /// Set once the user chose to quit, so the engine's exit is expected.
    pub quitting: AtomicBool,
    exited: Arc<(Mutex<bool>, Condvar)>,
}

#[derive(Deserialize)]
struct Ready {
    port: u16,
    token: String,
}

/// Why the engine stopped, when the splash can say more than that it did: it never started,
/// or it stopped before it was ready (so pressing Restart engine again may not help).
const WHY_NOT_STARTED: &str = concat!(
    "It could not be started. Quit ",
    env!("APP_NAME"),
    " and open it again."
);
const WHY_NOT_READY: &str = concat!(
    "It stopped while starting. If it does so again, quit ",
    env!("APP_NAME"),
    " and open it again."
);

/// The splash page, showing why the engine is not there (`#stopped`, with `why` when known)
/// or that it is starting.
fn splash_url(app: &AppHandle, state: &str, why: Option<&str>) -> Option<Url> {
    let base = app.get_webview_window(crate::MAIN_WINDOW)?.url().ok()?;
    let mut url = if base.scheme() == "http" && base.host_str() == Some(LOOPBACK) {
        // tauri://localhost on macOS and Linux, http://tauri.localhost on Windows
        let origin = if cfg!(windows) {
            "http://tauri.localhost"
        } else {
            "tauri://localhost"
        };
        Url::parse(&format!("{origin}/index.html")).ok()?
    } else {
        base
    };
    url.set_fragment(Some(state));
    url.set_query(None);
    if let Some(why) = why {
        url.query_pairs_mut().append_pair(SPLASH_WHY, why);
    }
    Some(url)
}

/// A sheet still over the window (a file chooser left open as the engine stopped) would cover
/// the splash's Restart engine: end it, as its Cancel would.
#[cfg(target_os = "macos")]
fn end_sheet(window: &tauri::WebviewWindow) {
    let Ok(ns) = window.ns_window() else { return };
    let ns = ns as usize;
    let _ = window.run_on_main_thread(move || {
        // SAFETY: ns_window() is this window's live NSWindow, used here on the main thread.
        let window = unsafe { &*(ns as *const objc2_app_kit::NSWindow) };
        if let Some(sheet) = window.attachedSheet() {
            window.endSheet(&sheet);
        }
    });
}

fn show_splash(app: &AppHandle, state: &str, why: Option<&str>) {
    if let (Some(window), Some(url)) = (
        app.get_webview_window(crate::MAIN_WINDOW),
        splash_url(app, state, why),
    ) {
        // the splash names no document: the running build's name alone
        let _ = window.set_title(&app.package_info().name);
        #[cfg(target_os = "macos")]
        end_sheet(&window);
        let _ = window.navigate(url);
    }
}

fn open_interface(app: &AppHandle, ready: &Ready) {
    let Some(window) = app.get_webview_window(crate::MAIN_WINDOW) else {
        return;
    };
    if let Ok(url) = Url::parse(&format!(
        "http://{LOOPBACK}:{}/?token={}",
        ready.port, ready.token
    )) {
        let _ = window.navigate(url);
    }
}

/// The bundled engine (`engine/` among the app's resources, see build-sidecar.sh), told
/// where to keep caches that should outlive one launch.
fn engine_command(app: &AppHandle) -> Result<Command, String> {
    let name = if cfg!(windows) {
        format!("{ENGINE_BIN}.exe")
    } else {
        ENGINE_BIN.to_string()
    };
    let program = app
        .path()
        .resolve(name, BaseDirectory::Resource)
        .map_err(|e| e.to_string())?;
    let mut command = app.shell().command(program).set_process_group(true);
    if let Ok(cache) = app.path().app_cache_dir() {
        command = command.env(CACHE_ENV, cache);
    }
    if cfg!(debug_assertions) && std::env::var_os(DATA_DIR_ENV).is_none() {
        if let Ok(data) = app.path().app_data_dir() {
            command = command.env(DATA_DIR_ENV, data);
        }
    }
    Ok(command)
}

/// Start the engine and follow it: open the interface when it is ready, show the
/// splash's "stopped" state if it ends without being asked to.
pub fn start(app: &AppHandle) {
    let engine = app.state::<Engine>();
    engine.port.store(0, Ordering::SeqCst);
    *engine.exited.0.lock().unwrap() = false;
    let spawned = engine_command(app).and_then(|cmd| cmd.spawn().map_err(|e| e.to_string()));
    let (mut events, child) = match spawned {
        Ok(pair) => pair,
        Err(e) => {
            eprintln!("{}: the engine could not start: {e}", crate::APP_TITLE);
            show_splash(app, SPLASH_STOPPED, Some(WHY_NOT_STARTED));
            return;
        }
    };
    let pid = child.pid() as i32;
    ENGINE_GROUP.store(pid, Ordering::SeqCst);
    *engine.child.lock().unwrap() = Some(child);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut ready = false;
        while let Some(event) = events.recv().await {
            match event {
                CommandEvent::Stdout(line) if !ready => {
                    if let Ok(r) = serde_json::from_slice::<Ready>(&line) {
                        ready = true;
                        app.state::<Engine>().port.store(r.port, Ordering::SeqCst);
                        open_interface(&app, &r);
                    }
                }
                CommandEvent::Stderr(line) => {
                    eprintln!("{}", String::from_utf8_lossy(&line).trim_end())
                }
                CommandEvent::Terminated(_) => {
                    if !release_group(&ENGINE_GROUP, pid) {
                        break;
                    }
                    let engine = app.state::<Engine>();
                    let (done, signal) = &*engine.exited;
                    *done.lock().unwrap() = true;
                    signal.notify_all();
                    engine.child.lock().unwrap().take();
                    engine.ended();
                    if !engine.quitting.load(Ordering::SeqCst) {
                        show_splash(&app, SPLASH_STOPPED, (!ready).then_some(WHY_NOT_READY));
                    }
                    break;
                }
                _ => {}
            }
        }
    });
}

/// Whether the engine `pid` is still the current one, marking then that none is. A restart
/// kills an engine that ignored "stop" without waiting for its end, so that end can arrive
/// after the next engine started; it must leave the new engine's child, flags and window alone.
fn release_group(group: &AtomicI32, pid: i32) -> bool {
    group
        .compare_exchange(pid, 0, Ordering::SeqCst, Ordering::SeqCst)
        .is_ok()
}

/// Ask the engine to stop, wait a moment for it to cancel its analyses, then make sure it is gone.
pub fn stop(app: &AppHandle) {
    let engine = app.state::<Engine>();
    engine.quitting.store(true, Ordering::SeqCst);
    let Some(mut child) = engine.child.lock().unwrap().take() else {
        return;
    };
    let _ = child.write(STOP_LINE.as_bytes());
    let (done, signal) = &*engine.exited;
    let guard = done.lock().unwrap();
    let (guard, _) = signal
        .wait_timeout_while(guard, STOP_GRACE, |exited| !*exited)
        .unwrap();
    if !*guard {
        // the whole group (set_process_group): anything the engine started goes too
        let _ = child.kill();
    }
    ENGINE_GROUP.store(0, Ordering::SeqCst);
}

/// When the app itself is terminated (SIGTERM, SIGHUP, SIGINT), pass SIGTERM to the
/// engine's process group, which cancels its analyses and exits, then end as the signal
/// asks. Only async-signal-safe calls here.
#[cfg(unix)]
pub fn forward_termination() {
    extern "C" fn on_signal(sig: libc::c_int) {
        let group = ENGINE_GROUP.load(Ordering::SeqCst);
        // SAFETY: kill, signal and raise are async-signal-safe.
        unsafe {
            if group > 0 {
                libc::kill(-group, libc::SIGTERM);
            }
            libc::signal(sig, libc::SIG_DFL);
            libc::raise(sig);
        }
    }
    for sig in [libc::SIGTERM, libc::SIGHUP, libc::SIGINT] {
        // SAFETY: installs a handler that only makes async-signal-safe calls.
        unsafe {
            libc::signal(
                sig,
                on_signal as extern "C" fn(libc::c_int) as libc::sighandler_t,
            );
        }
    }
}

/// The splash's "Restart engine" and the interface's reconnect: a fresh engine on a new port.
#[tauri::command]
pub async fn restart_engine(app: AppHandle) {
    stop(&app);
    let engine = app.state::<Engine>();
    engine.ended();
    engine.quitting.store(false, Ordering::SeqCst);
    show_splash(&app, SPLASH_STARTING, None);
    start(&app);
}

/// The splash, loaded: the page gets the keyboard, so Return or Space presses its focused
/// Restart engine. Leaving the engine's page for the splash swaps WebKit's content view, and
/// with it the window's first responder, so keys would otherwise go nowhere. Only the
/// window's own first responder changes: the app is not brought in front of another.
pub fn on_page_load(window: &tauri::WebviewWindow, payload: &PageLoadPayload<'_>) {
    let own =
        payload.url().scheme() == "tauri" || payload.url().host_str() == Some("tauri.localhost");
    if own && payload.event() == PageLoadEvent::Finished {
        let _ = window.as_ref().set_focus();
    }
}

/// The window may show its own splash and the engine's pages; any other web link opens
/// in the system browser instead of replacing the app.
pub fn allow_navigation(app: &AppHandle, url: &Url) -> bool {
    let own = matches!(url.scheme(), "tauri") || url.host_str() == Some("tauri.localhost");
    let port = app.state::<Engine>().port.load(Ordering::SeqCst);
    let engine = url.scheme() == "http"
        && url.host_str() == Some(LOOPBACK)
        && port != 0
        && url.port() == Some(port);
    if own || engine {
        return true;
    }
    if matches!(url.scheme(), "http" | "https") {
        let _ = app.opener().open_url(url.as_str(), None::<&str>);
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_replaced_engines_late_end_leaves_the_new_engine_alone() {
        let group = AtomicI32::new(200); // the restart's new engine
        assert!(!release_group(&group, 100)); // the old engine's end, arriving late
        assert_eq!(group.load(Ordering::SeqCst), 200);
        assert!(release_group(&group, 200));
        assert_eq!(group.load(Ordering::SeqCst), 0);
    }
}
