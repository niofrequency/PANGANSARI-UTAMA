// After a new release, a phone still running the previous one can ask for
// a screen's code file that no longer exists (each release has new file
// names). The server then answers with the HTML page instead, and the
// browser fails with "'text/html' is not a valid JavaScript MIME type" /
// "Failed to fetch dynamically imported module". The fix is simply to load
// the new release — reload once, quietly, instead of showing an error.
const STALE = /not a valid JavaScript MIME type|dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Loading chunk \d+ failed/i;
const KEY = 'psu_stale_reload_at';
// Set once this page has asked for a reload: anything that fails on it
// while the browser is leaving is expected, not worth reporting.
let reloading = false;
export const isReloading = () => reloading;

export function isStaleBuildError(err: unknown): boolean {
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err ?? '');
  return STALE.test(msg);
}

// Reloads at most once a minute (so a real outage can't loop). Returns
// true if a reload was started.
export function reloadForNewVersion(): boolean {
  try {
    const last = Number(sessionStorage.getItem(KEY) || 0);
    if (Date.now() - last < 60_000) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch { /* private mode: still reload once */ }
  reloading = true;
  window.location.reload();
  return true;
}
