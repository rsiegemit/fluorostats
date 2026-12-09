// The splash shows "Starting…" until the shell opens the engine's interface; the shell
// sends it back here as #stopped when the engine ends unasked, with a way to restart it.
document.addEventListener("contextmenu", (e) => e.preventDefault());

function show() {
  const stopped = location.hash === "#stopped";
  document.getElementById("starting").hidden = stopped;
  document.getElementById("stopped").hidden = !stopped;
  if (stopped) document.getElementById("restart").focus();
}

document.getElementById("restart").addEventListener("click", () => {
  location.hash = "#starting";
  window.__TAURI_INTERNALS__.invoke("restart_engine");
});

window.addEventListener("hashchange", show);
show();
