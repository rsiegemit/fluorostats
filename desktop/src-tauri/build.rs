fn main() {
    // The app's own commands need a permission like any plugin's (capabilities/main.json).
    let manifest = tauri_build::AppManifest::new().commands(&["save_file", "set_busy", "restart_engine"]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
        .expect("the Tauri build script failed");
}
