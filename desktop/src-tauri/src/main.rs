// FluoroStats as a desktop app: one native window over the FluoroStats engine (the
// Python GUI server, bundled as a sidecar). The window first shows its own splash page;
// once the engine reports `{port, token}` on stdout the window opens the engine's
// interface on 127.0.0.1, and the interface reaches the window through `host` (gui/src/lib/host).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod choose;
mod close;
mod engine;
mod finished;
mod opened;
mod save;
#[cfg(debug_assertions)]
mod self_update;
#[cfg(all(feature = "snapshot", target_os = "macos"))]
mod snapshot;
mod zoom;

use tauri::{RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_window_state::StateFlags;

/// The one window's label (capabilities/main.json grants it its permissions by this name).
pub const MAIN_WINDOW: &str = "main";
/// The app's name, for what it prints (its window is titled by the running build's own name,
/// `package_info().name`: "FluoroStats Dev" in a development build).
pub const APP_TITLE: &str = env!("APP_NAME");
/// The window's first size, in logical pixels.
const DEFAULT_WINDOW: (f64, f64) = (1440.0, 900.0);
/// The smallest window the interface is laid out for: small enough to fit a 1280 × 800 or
/// 1366 × 768 screen with its menu bar, title bar and Dock (gui/e2e/laptop.spec.ts).
const MIN_WINDOW: (f64, f64) = (1024.0, 640.0);
/// Where macOS draws the window's three buttons in the top bar; the interface pads its
/// header past them (--traffic-lights-w in gui/src/styles/tokens.css).
#[cfg(target_os = "macos")]
const TRAFFIC_LIGHTS: (f64, f64) = (16.0, 20.0);

/// The one window, at its default size; the window-state plugin then restores the last one.
fn build_window(app: &tauri::AppHandle) -> tauri::Result<()> {
    let nav = app.clone();
    let builder = WebviewWindowBuilder::new(app, MAIN_WINDOW, WebviewUrl::App("index.html".into()))
        // the running build's own name ("FluoroStats Dev" in a development build), as its menus say
        .title(&app.package_info().name)
        .inner_size(DEFAULT_WINDOW.0, DEFAULT_WINDOW.1)
        .min_inner_size(MIN_WINDOW.0, MIN_WINDOW.1)
        .on_navigation(move |url| engine::allow_navigation(&nav, url))
        .on_page_load(|window, payload| engine::on_page_load(&window, &payload));
    #[cfg(target_os = "macos")]
    let builder = builder
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true)
        .traffic_light_position(tauri::LogicalPosition::new(
            TRAFFIC_LIGHTS.0,
            TRAFFIC_LIGHTS.1,
        ));
    let window = builder.build()?;
    #[cfg(target_os = "macos")]
    window.with_webview(|webview| {
        // Tab reaches every button and link, as on a web page. WebKit's default follows
        // macOS's "Keyboard navigation" setting (off out of the box): Tab reaches only fields.
        // SAFETY: on macOS `inner()` is this window's live WKWebView, called on the main thread.
        unsafe {
            let view: &objc2_web_kit::WKWebView = &*webview.inner().cast();
            view.configuration().preferences().setTabFocusesLinks(true);
        }
    })?;
    #[cfg(not(target_os = "macos"))]
    let _ = window;
    Ok(())
}

fn main() {
    let app = tauri::Builder::default()
        // first: a second launch hands its paths to this one, brings it forward and quits
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            opened::receive(app, opened::from_args(&args, &cwd));
            close::show_window(app);
        }))
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(
            // a window sent to the background must not reopen hidden
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all() - StateFlags::VISIBLE)
                .build(),
        )
        .manage(engine::Engine::default())
        .manage(opened::Opened::default())
        .manage(zoom::Zoom::default())
        .manage(finished::Unseen::default())
        .manage(save::LastSaved::default())
        .invoke_handler(tauri::generate_handler![
            save::save_file,
            choose::choose_folder,
            close::set_busy,
            engine::restart_engine,
            finished::run_finished,
            opened::take_opened,
            zoom::zoom_window
        ])
        .setup(|app| {
            #[cfg(unix)]
            engine::forward_termination();
            build_window(app.handle())?;
            zoom::restore(app.handle());
            #[cfg(target_os = "macos")]
            close::route_quit(app.handle());
            engine::start(app.handle());
            #[cfg(debug_assertions)]
            self_update::run_if_asked(app.handle());
            #[cfg(all(feature = "snapshot", target_os = "macos"))]
            snapshot::watch(app.handle());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect(concat!(env!("APP_NAME"), " could not start"));

    app.run(|handle, event| match event {
        RunEvent::WindowEvent {
            label,
            event: WindowEvent::CloseRequested { api, .. },
            ..
        } if label == MAIN_WINDOW => close::on_close_requested(handle, &api),
        RunEvent::WindowEvent {
            label,
            event: WindowEvent::Focused(true),
            ..
        } if label == MAIN_WINDOW => finished::seen(handle),
        RunEvent::ExitRequested { api, .. } => close::on_exit_requested(handle, &api),
        RunEvent::Exit => engine::stop(handle),
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => close::show_window(handle),
        // Finder's Open With, a drop on the Dock icon, `open -a FluoroStats <path>`
        // Opening a file or folder brings the app forward, as macOS apps do, even from `open -g` (r37 desktop-window F1; owner-decided).
        #[cfg(target_os = "macos")]
        RunEvent::Opened { urls } => {
            opened::receive(handle, opened::from_urls(&urls));
            close::show_window(handle);
        }
        _ => {}
    });
}
