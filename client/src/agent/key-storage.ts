// The student's Novedu API key, remembered across page loads so that moving to
// the next exercise (a full page load - the playground has no client routing)
// does not mean pasting the key again.
//
// Every access is guarded: private-browsing modes and locked-down school
// profiles make localStorage throw rather than simply return nothing, and a
// missing key only costs a re-paste, so failing quietly is the right call.
//
// The server's start page (home.hbs) removes both entries, so that logging out of
// the playground also logs out of the agent. Keep the names in sync.
//
// The optional namespace keeps the key of another playground on the same origin apart.

const KEY_API_KEY = "noveduApiKey";
const KEY_ACTIVITY_TITLE = "noveduActivityTitle";

export function getStoredApiKey(namespace = ""): string | undefined {
  try {
    return localStorage.getItem(namespace + KEY_API_KEY)?.trim() || undefined;
  } catch {
    return undefined;
  }
}

/** The title of the activity the stored key belongs to. Unknown for a pasted key. */
export function getStoredActivityTitle(namespace = ""): string | undefined {
  try {
    return localStorage.getItem(namespace + KEY_ACTIVITY_TITLE) || undefined;
  } catch {
    return undefined;
  }
}

export function setStoredApiKey(apiKey: string, activityTitle?: string, namespace = "") {
  try {
    // First, so that the title of another activity never stays next to this key.
    localStorage.removeItem(namespace + KEY_ACTIVITY_TITLE);
    localStorage.setItem(namespace + KEY_API_KEY, apiKey);
    if (activityTitle) localStorage.setItem(namespace + KEY_ACTIVITY_TITLE, activityTitle);
  } catch {
    // The agent still works for this page load, it just will not be remembered.
  }
}

// Workshop links can carry a key as `#noveduApiKey=nvk-…`. The fragment never
// leaves the browser, so the key stays out of server logs and Referer headers.
// It is stored like a pasted key - the startup check still decides whether it
// works - and removed from the address bar at once, so it does not linger on a
// projected screen or in the history.
export function adoptApiKeyFromUrl(namespace = "") {
  const params = new URLSearchParams(window.location.hash.slice(1));
  if (!params.has(KEY_API_KEY)) return;

  const apiKey = params.get(KEY_API_KEY)?.trim();
  if (apiKey) setStoredApiKey(apiKey, undefined, namespace);
  params.delete(KEY_API_KEY);
  const rest = params.toString();
  history.replaceState(history.state, "", `${window.location.pathname}${window.location.search}${rest ? `#${rest}` : ""}`);
}

export function clearStoredApiKey(namespace = "") {
  try {
    localStorage.removeItem(namespace + KEY_API_KEY);
    localStorage.removeItem(namespace + KEY_ACTIVITY_TITLE);
  } catch {
    // Nothing to do - there is no way to forget what we cannot reach.
  }
}

/** Calls back when the key was removed while this page was open or kept for "Back". */
export function onStoredApiKeyRemoved(callback: () => void, namespace = "") {
  window.addEventListener("storage", (event) => {
    if (event.key === namespace + KEY_API_KEY && event.newValue === null) callback();
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted && !getStoredApiKey(namespace)) callback();
  });
}
