import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/600.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { QuickCaptureWindow } from "./components/QuickCaptureWindow";
import "./index.css";

const isQuickCapture =
  new URLSearchParams(window.location.search).get("mode") === "quick-capture";

createRoot(document.getElementById("root")!).render(
  <StrictMode>{isQuickCapture ? <QuickCaptureWindow /> : <App />}</StrictMode>
);
