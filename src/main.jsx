import React from "react";
import { createRoot } from "react-dom/client";
import Router from "./Router.jsx";
import { initSeason } from "./lib/params";
import { reloadForStaleChunk } from "./lib/staleChunk";

import "./styles/index.css";
import "./styles/App.css";

// Start fetching season immediately but don't block render -
// the navbar and theme shell should appear instantly.
// Season resolves before component useEffects fire their first API calls.
initSeason();

// Vite fires this when a lazy chunk from a previous deploy is gone.
window.addEventListener("vite:preloadError", (event) => {
  if (reloadForStaleChunk()) event.preventDefault();
});
createRoot(document.getElementById("root")).render(<Router />);
