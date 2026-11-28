import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.jsx";
import { LEGACY_HASHES } from "./routes.js";

import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/components.css";

// The HTML prototype addressed views by hash. Rewrite those links to real paths before
// the router mounts, so an old bookmark lands in the right place instead of on Overview.
const legacy = LEGACY_HASHES[window.location.hash];
if (legacy) {
  window.history.replaceState(null, "", legacy);
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
