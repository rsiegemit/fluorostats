// The engine: the bundled `fluorostats-server` sidecar. It binds 127.0.0.1 on a free
// port and prints one line, `{"port": …, "token": …}`, when it is ready; the window
// then opens `http://127.0.0.1:<port>/?token=…`, which sets the launch cookie and
// redirects to the interface. A line "stop" on its stdin (or stdin closing) makes it
// cancel running analyses and exit.

use std::sync::atomic::{AtomicBool, AtomicU16, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

use serde::Deserialize;
use tauri::path::BaseDirectory;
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

/// The splash page, showing why the engine is not there (`#stopped`) or that it is starting.
fn splash_url(app: &AppHandle, state: &str) -> Option<Url> {
    let base = app.get_webview_window(crate::MAIN_WINDOW)?.url().ok()?;
    let mut url = if base.scheme() == "http" && base.host_str() == Some(LOOPBACK) {
        // tauri://localhost on macOS and Linux, http://tauri.localhost on Windows
        let origin = if cfg!(windows) { "http://tauri.localhost" } else { "tauri://localhost" };
        Url::parse(&format!("{origin}/index.html")).ok()?
    } else {
        base
    };
    url.set_fragment(Some(state));
    Some(url)
}

fn show_splash(app: &AppHandle, state: &str) {
    if let (Some(window), Some(url)) = (app.get_webview_window(crate::MAIN_WINDOW), splash_url(app, state)) {
        let _ = window.navigate(url);
    }
}

fn open_interface(app: &AppHandle, ready: &Ready) {
    let Some(window) = app.get_webview_window(crate::MAIN_WINDOW) else { return };
    if let Ok(url) = Url::parse(&format!("http://{LOOPBACK}:{}/?token={}", ready.port, ready.token)) {
        let _ = window.navigate(url);
    }
}

/// The bundled engine (`engine/` among the app's resources, see build-sidecar.sh), told
/// where to keep caches that should outlive one launch.
fn engine_command(app: &AppHandle) -> Result<Command, String> {
    let name = if cfg!(windows) { format!("{ENGINE_BIN}.exe") } else { ENGINE_BIN.to_string() };
    let program = app.path().resolve(name, BaseDirectory::Resource).map_err(|e| e.to_string())?;
    let mut command = app.shell().command(program);
    if let Ok(cache) = app.path().app_cache_dir() {
        command = command.env("FLUOROSTATS_CACHE", cache);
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
            eprintln!("FluoroStats: the engine could not start: {e}");
            show_splash(app, SPLASH_STOPPED);
            return;
        }
    };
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
                CommandEvent::Stderr(line) => eprintln!("{}", String::from_utf8_lossy(&line).trim_end()),
                CommandEvent::Terminated(_) => {
                    let engine = app.state::<Engine>();
                    let (done, signal) = &*engine.exited;
                    *done.lock().unwrap() = true;
                    signal.notify_all();
                    engine.child.lock().unwrap().take();
                    if !engine.quitting.load(Ordering::SeqCst) {
                        show_splash(&app, SPLASH_STOPPED);
                    }
                    break;
                }
                _ => {}
            }
        }
    });
}

/// Ask the engine to stop, wait a moment for it to cancel its analyses, then make sure it is gone.
pub fn stop(app: &AppHandle) {
    let engine = app.state::<Engine>();
    engine.quitting.store(true, Ordering::SeqCst);
    let Some(mut child) = engine.child.lock().unwrap().take() else { return };
    let _ = child.write(b"stop\n");
    let (done, signal) = &*engine.exited;
    let guard = done.lock().unwrap();
    let (guard, _) = signal.wait_timeout_while(guard, STOP_GRACE, |exited| !*exited).unwrap();
    if !*guard {
        let _ = child.kill();
    }
}

/// The splash's "Restart engine" and the interface's reconnect: a fresh engine on a new port.
#[tauri::command]
pub async fn restart_engine(app: AppHandle) {
    stop(&app);
    app.state::<Engine>().quitting.store(false, Ordering::SeqCst);
    show_splash(&app, SPLASH_STARTING);
    start(&app);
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
