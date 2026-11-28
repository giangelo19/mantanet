/** Single source of truth for routes and nav order. Nav and App both read this. */

export const ROUTES = [
  { path: "/", key: "overview", label: "Overview" },
  { path: "/console", key: "console", label: "Console" },
];

/** The prototype used hash routing (#overview, #detect). Keep old links working. */
export const LEGACY_HASHES = {
  "#overview": "/",
  "#detect": "/console",
};
