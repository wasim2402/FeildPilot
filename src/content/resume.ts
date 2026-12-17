/**
 * Older portals reload the page when a dropdown changes (ASP.NET AutoPostBack). If that happens
 * because of Fill, the fill carries on after the reload. Only a reload that begins while Fill is
 * running counts, and only on the same page, so nothing is ever filled that the user did not ask for.
 */
const KEY = 'fieldpilot-resume';
const MAX_RELOADS = 12;
const MAX_AGE = 60_000;

let reloads = 0;

/** Call when Fill starts; call the returned function when it ends. */
export function watchForReload(): () => void {
  const note = () => { try { sessionStorage.setItem(KEY, JSON.stringify({ path: location.pathname, at: Date.now(), reloads: reloads + 1 })); } catch { /* storage blocked */ } };
  addEventListener('beforeunload', note);
  return () => { removeEventListener('beforeunload', note); reloads = 0; };
}

/** True once, right after a reload that interrupted Fill. */
export function shouldResume(): boolean {
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    if (!raw) return false;
    const s = JSON.parse(raw) as { path: string; at: number; reloads: number };
    if (s.path !== location.pathname || Date.now() - s.at > MAX_AGE || s.reloads > MAX_RELOADS) return false;
    reloads = s.reloads;
    return true;
  } catch { return false; }
}
