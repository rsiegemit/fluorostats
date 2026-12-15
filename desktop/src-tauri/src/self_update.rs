// Debug builds only: the updater round trip of .github/workflows/desktop.yml. With
// SELF_UPDATE_ENV set, the app checks its updater endpoint, downloads the update, verifies
// its signature and installs it with nothing asked, then quits: 0 once installed, 1 when
// nothing was offered or a step failed. The endpoint and the key are the test build's own
// (`tauri build --debug --config …`); a release build never has this module.
#[cfg(not(debug_assertions))]
compile_error!("the self-update is for debug builds only");

use tauri::AppHandle;
use tauri_plugin_updater::UpdaterExt;

/// Check, download, verify and install; the version installed.
async fn install(app: &AppHandle) -> Result<String, String> {
    let update = app
        .updater()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?
        .ok_or("no update was offered")?;
    // Windows: the installer is started and this process exits here
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|e| e.to_string())?;
    Ok(update.version)
}

pub fn run_if_asked(app: &AppHandle) {
    if std::env::var_os(env!("SELF_UPDATE_ENV")).is_none() {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let code = match install(&app).await {
            Ok(version) => {
                println!("{}: installed {version}", crate::APP_TITLE);
                0
            }
            Err(e) => {
                eprintln!("{}: the update failed: {e}", crate::APP_TITLE);
                1
            }
        };
        app.exit(code);
    });
}
