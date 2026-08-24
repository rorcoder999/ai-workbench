import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { ErrorBoundary, installGlobalErrorCapture } from "./components/ErrorBoundary";
import { logWrite } from "./lib/bridge";
import "./index.css";

// Before anything renders, so a failure during first mount is still captured.
installGlobalErrorCapture();

const root = document.getElementById("root");
if (!root) {
  logWrite("error", "boot", "#root missing from index.html");
  throw new Error("#root missing from index.html");
}

logWrite("info", "boot", "shell UI mounting");

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
