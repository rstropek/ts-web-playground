// Choosing a Novedu activity with the school login. The playground server talks to
// Novedu; the browser only gets the titles and, once chosen, the key of one activity.

const ACTIVITIES_URL = "/api/novedu-activities";

export interface Activity {
  code: string;
  title: string;
}

export type ActivitiesResult =
  | { status: "ready"; activities: Activity[] }
  /** Nobody is logged in with the school account, or the server needs a fresh login. */
  | { status: "login-needed" }
  /** TAN login, or the client runs without the server: only a pasted key works. */
  | { status: "key-only" }
  /** The student has never signed in to Novedu. */
  | { status: "no-novedu-account" }
  | { status: "unavailable" };

export type ActivityKeyResult =
  | { status: "ready"; apiKey: string; title: string }
  | { status: "not-found" }
  | Exclude<ActivitiesResult, { status: "ready" }>;

export async function loadActivities(): Promise<ActivitiesResult> {
  try {
    const response = await fetch(ACTIVITIES_URL);
    // Without the server, Vite answers with a 404 or the index page.
    if (response.status < 500 && !response.headers.get("Content-Type")?.includes("application/json")) {
      return { status: "key-only" };
    }
    if (!response.ok) return { status: "unavailable" };
    return await response.json() as ActivitiesResult;
  } catch {
    return { status: "unavailable" };
  }
}

/** Creates the key if the student has none for this activity yet. */
export async function requestActivityKey(code: string): Promise<ActivityKeyResult> {
  try {
    const response = await fetch(ACTIVITIES_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    if (!response.ok) return { status: "unavailable" };
    return await response.json() as ActivityKeyResult;
  } catch {
    return { status: "unavailable" };
  }
}

/** Ends a school login that was only for the agent. */
export async function endAgentLogin() {
  try {
    await fetch(ACTIVITIES_URL, { method: "DELETE" });
  } catch {
    // Without the server there is no login to end.
  }
}

/** Accepts what teachers share: the bare code or the link to the activity. */
export function parseActivityCode(input: string): string | undefined {
  let code = input.trim();
  if (/^https?:\/\//i.test(code)) {
    if (!URL.canParse(code)) return undefined;
    const url = new URL(code);
    if (!/(^|\.)novedu\.at$/.test(url.hostname)) return undefined;
    code = url.pathname.replace(/^\/|\/$/g, "");
  }
  code = code.toLowerCase();
  return /^[a-z0-9-]{1,32}$/.test(code) ? code : undefined;
}
