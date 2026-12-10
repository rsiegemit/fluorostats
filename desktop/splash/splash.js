// The splash shows "Starting…" until the shell opens the engine's interface; the shell
// sends it back here as #stopped when the engine ends unasked, with a way to restart it.
// SPLASH (shell.js, from desktop/shell.env) names the states the shell sends.
document.addEventListener("contextmenu", (e) => e.preventDefault());

function show() {
  const stopped = location.hash === `#${SPLASH.stopped}`;
  document.getElementById("starting").hidden = stopped;
  document.getElementById("stopped").hidden = !stopped;
  // why it stopped, when the shell knows more (?why=, shell.env SPLASH_WHY): it never started, or stopped while starting
  const why = new URLSearchParams(location.search).get(SPLASH.why);
  document.getElementById("why").textContent = why ?? "";
  document.getElementById("why").hidden = !stopped || !why;
  if (stopped) document.getElementById("restart").focus();
}

document.getElementById("restart").addEventListener("click", () => {
  location.hash = `#${SPLASH.starting}`;
  // the shell's command (shell.env CMD_RESTART)
  window.__TAURI_INTERNALS__.invoke(SPLASH.restart);
});

window.addEventListener("hashchange", show);
show();
