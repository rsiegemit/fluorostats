// Choosing a folder to put something in (where a run's results go): macOS's Open sheet
// with its default button saying what the choice does ("Choose"), not "Open". The dialog
// plugin offers no button title, so the Mac app shows the sheet itself; elsewhere the
// interface keeps the plugin's chooser, whose systems say "Select Folder".

/// The folder the user chose in a sheet over `window` titled `title` (shown as its
/// message), starting in `start`, its default button reading `prompt`; None when cancelled.
#[tauri::command]
pub async fn choose_folder(
    window: tauri::WebviewWindow,
    title: String,
    start: Option<String>,
    prompt: String,
) -> Result<Option<String>, String> {
    let (tx, rx) = std::sync::mpsc::channel();
    #[cfg(target_os = "macos")]
    {
        let sheet_over = window.clone();
        window
            .run_on_main_thread(move || {
                if let Err(e) =
                    show_sheet(&sheet_over, &title, start.as_deref(), &prompt, tx.clone())
                {
                    let _ = tx.send(Err(e));
                }
            })
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (window, title, start, prompt);
        let _ = tx.send(Err(
            "the interface chooses folders with the dialog plugin here".to_string(),
        ));
    }
    tauri::async_runtime::spawn_blocking(move || rx.recv().map_err(|e| e.to_string())?)
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(target_os = "macos")]
fn show_sheet(
    window: &tauri::WebviewWindow,
    title: &str,
    start: Option<&str>,
    prompt: &str,
    tx: std::sync::mpsc::Sender<Result<Option<String>, String>>,
) -> Result<(), String> {
    use block2::RcBlock;
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSModalResponse, NSModalResponseOK, NSOpenPanel, NSWindow};
    use objc2_foundation::{NSString, NSURL};

    let mtm = MainThreadMarker::new().ok_or("not on the main thread")?;
    let ns_window = window.ns_window().map_err(|e| e.to_string())?;
    // SAFETY: tao hands over the window's live NSWindow, used here on the main thread.
    let ns_window = unsafe { &*(ns_window as *const NSWindow) };
    let panel = NSOpenPanel::openPanel(mtm);
    panel.setCanChooseDirectories(true);
    panel.setCanChooseFiles(false);
    panel.setAllowsMultipleSelection(false);
    panel.setCanCreateDirectories(true);
    panel.setMessage(Some(&NSString::from_str(title)));
    panel.setPrompt(Some(&NSString::from_str(prompt)));
    if let Some(start) = start {
        panel.setDirectoryURL(Some(&NSURL::fileURLWithPath(&NSString::from_str(start))));
    }
    let chosen = panel.clone();
    let done = RcBlock::new(move |response: NSModalResponse| {
        let path = (response == NSModalResponseOK)
            .then(|| chosen.URLs().firstObject())
            .flatten()
            .and_then(|url| url.path())
            .map(|p| p.to_string());
        let _ = tx.send(Ok(path));
    });
    panel.beginSheetModalForWindow_completionHandler(ns_window, &done);
    Ok(())
}
