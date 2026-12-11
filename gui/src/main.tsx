import React from "react";
import ReactDOM from "react-dom/client";
import "./styles/tokens.css";
import "./styles/base.css";
import "./lib/host/desktop.css";
import { host, installHost } from "./lib/host";
import { App } from "./app/App";
import { tabToEveryControl } from "./lib/webkitTab";

installHost();
// WebKit (Safari, the desktop app) reaches buttons with plain Tab too
tabToEveryControl();
// the desktop app's remembered state is read before the interface shows
void host.ready().then(() =>
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  ),
);
