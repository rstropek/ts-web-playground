export type PlaygroundUser = {
  userId: string;
  firstName?: string;
  repository?: string;
  canSaveToCloud: boolean;
};

/** Null is an anonymous user. Undefined means that the user could not be determined. */
export async function loadPlaygroundUser(): Promise<PlaygroundUser | null | undefined> {
  try {
    const response = await fetch("/me", { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (response.status === 403) return null;
    if (response.status === 404 && !response.headers.get("Content-Type")?.includes("application/json")) {
      return null; // The standalone client has no /me route.
    }
    if (!response.ok && response.status !== 404) return undefined;

    const data: Partial<PlaygroundUser> = await response.json();
    if (typeof data?.userId === "string" && data.userId) {
      return {
        userId: data.userId,
        firstName: data.firstName,
        repository: data.repository,
        canSaveToCloud: response.ok && !!data.repository?.trim(),
      };
    }
  } catch {
    // Keep the editor usable without recovering or sharing a draft under an unknown identity.
  }
}

/** Shows the first name, linked to the student's repository if there is one. */
export function showUserName(element: HTMLElement, user: PlaygroundUser | null | undefined) {
  if (user?.firstName && user.repository) {
    const repositoryLink = document.createElement("a");
    repositoryLink.target = "_blank";
    repositoryLink.href = `https://github.com/Teaching-HTL-Leonding/${encodeURIComponent(user.repository)}`;
    repositoryLink.textContent = user.firstName;
    element.replaceChildren(repositoryLink);
  } else {
    element.textContent = user?.firstName ?? "Anonymous";
  }
}
