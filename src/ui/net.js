const token = new URLSearchParams(location.search).get("t");
/** Behind a private link (?t=...), every request to kap has to carry the token of the page. */
export const own = (path) => (token && path.startsWith("/") ? `${path}${path.includes("?") ? "&" : "?"}t=${encodeURIComponent(token)}` : path);
