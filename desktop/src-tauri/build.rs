use std::fs;

/// The names the shell's parts share (desktop/shell.env), as `KEY=value` pairs.
fn shell_names() -> Vec<(String, String)> {
    let text = fs::read_to_string("../shell.env").expect("desktop/shell.env is missing");
    text.lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .map(|l| {
            let (k, v) = l
                .split_once('=')
                .expect("shell.env: write each name as KEY=value");
            (k.to_string(), v.to_string())
        })
        .collect()
}

fn main() {
    println!("cargo:rerun-if-changed=../shell.env");
    println!("cargo:rerun-if-changed=../../gui/src/styles/tokens.css");
    println!("cargo:rerun-if-changed=../../gui/public/brand/logo-on-dark.svg");
    println!("cargo:rerun-if-changed=tauri.conf.json");

    let names = shell_names();
    let name = |key: &str| {
        names
            .iter()
            .find(|(k, _)| k == key)
            .map(|(_, v)| v.clone())
            .unwrap_or_else(|| panic!("shell.env has no {key}"))
    };
    for (k, v) in &names {
        println!("cargo:rustc-env={k}={v}");
    }
    // the engine's folder must be the one the bundle carries
    let conf = fs::read_to_string("tauri.conf.json").expect("tauri.conf.json is missing");
    assert!(
        conf.contains(&format!("\"{}/\"", name("ENGINE_DIR"))),
        "tauri.conf.json bundle.resources must list {}/ (shell.env ENGINE_DIR)",
        name("ENGINE_DIR")
    );
    // the bundle's name is the app's
    assert!(
        conf.contains(&format!("\"productName\": \"{}\"", name("APP_NAME"))),
        "tauri.conf.json productName must be shell.env APP_NAME"
    );

    // The splash page reads the interface's own tokens, logo and the shell's state names
    // (git-ignored copies, written before Tauri embeds the page).
    fs::copy("../../gui/src/styles/tokens.css", "../splash/tokens.css")
        .expect("could not copy gui/src/styles/tokens.css to the splash page");
    // the brand's lockup, the one Home shows
    fs::copy(
        "../../gui/public/brand/logo-on-dark.svg",
        "../splash/logo-on-dark.svg",
    )
    .expect("could not copy the brand's logo to the splash page");
    let states = format!(
        "// Written by src-tauri/build.rs from desktop/shell.env; do not edit.\nconst SPLASH = {{ starting: \"{}\", stopped: \"{}\", why: \"{}\", restart: \"{}\" }};\n",
        name("SPLASH_STARTING"),
        name("SPLASH_STOPPED"),
        name("SPLASH_WHY"),
        name("CMD_RESTART")
    );
    fs::write("../splash/shell.js", states).expect("could not write splash/shell.js");

    // The app's own commands (shell.env CMD_*) need a permission like any plugin's (capabilities/main.json).
    let commands: Vec<&'static str> = names
        .iter()
        .filter(|(k, _)| k.starts_with("CMD_"))
        .map(|(_, v)| &*v.clone().leak())
        .collect();
    let manifest = tauri_build::AppManifest::new().commands(commands.leak());
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
        .expect("the Tauri build script failed");
}
