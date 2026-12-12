import type { Files } from "./files";

const autosaveInterval = 1000;

type Draft = {
  files: Record<string, string>;
  activeFile?: string;
};

function readDraft(key: string): Draft {
  const value = localStorage.getItem(key);
  if (value === null) return { files: {} };

  const draft: Draft = JSON.parse(value);
  if (!draft?.files || typeof draft.files !== "object" || Array.isArray(draft.files)) {
    throw new Error("Invalid editor draft");
  }
  return draft;
}

/** A null owner is anonymous. An undefined owner could not be verified. */
export function mountEditorDraft(files: Files, exerciseUrl: string, owner: string | null | undefined, indicator: HTMLElement) {
  function show(message: string, error = false) {
    if (indicator.textContent !== message) indicator.textContent = message;
    indicator.classList.toggle("draft-error", error);
  }

  if (owner === undefined) {
    show("Draft unavailable", true);
    return { restoredFile: undefined, clear(_fileNames?: string[]) {} };
  }

  // Never recover older keys that were shared between signed-in accounts.
  const key = "playground_draft_v2:" + JSON.stringify([owner, exerciseUrl]);
  const editableFiles = files.getEditableFiles();
  const baseline = new Map<string, string>();
  const pending = new Map<string, string>();
  const pendingRemovals = new Set<string>();
  let restoredFile: string | undefined;
  let hasDraft = false;
  let clearPending = false;
  let lastEdit = -Infinity;
  let failed = false;

  try {
    const draft = readDraft(key);
    for (const file of editableFiles) {
      if (!Object.prototype.hasOwnProperty.call(draft.files, file.fileName)) continue;
      const content = draft.files[file.fileName];
      if (typeof content !== "string") continue;
      file.replaceContent(content);
      hasDraft = true;
      if (draft.activeFile === file.fileName) restoredFile = file.fileName;
    }
  } catch {
    // A blocked or unreadable draft must not stop the editor from opening.
    failed = true;
    show("Could not read draft", true);
  }
  if (hasDraft) show("Draft saved");

  for (const file of editableFiles) {
    baseline.set(file.fileName, file.model.getValue());
    file.model.onDidChangeContent((event) => {
      if (event.isFlush) return;

      const content = file.model.getValue();
      pending.delete(file.fileName);
      if (content !== baseline.get(file.fileName)) pending.set(file.fileName, content);
      lastEdit = Date.now();
      if (!failed) show(pending.size ? "Saving draft" : hasDraft ? "Draft saved" : "");
      if (!pending.size && failed && !clearPending && !pendingRemovals.size) {
        failed = false;
        show(hasDraft ? "Draft saved" : "");
      }
    });
  }

  function flush() {
    const removing = clearPending || pendingRemovals.size > 0;
    if (removing || pending.size) {
      try {
        const draft = clearPending ? { files: {} } : readDraft(key);
        for (const fileName of pendingRemovals) {
          delete draft.files[fileName];
        }
        const updatedFiles = { ...draft.files, ...Object.fromEntries(pending) };
        const fileNames = Object.keys(updatedFiles);
        if (fileNames.length > 0) {
          const previousActiveFile = draft.activeFile;
          const activeFile = [...pending.keys()].pop() ??
            (previousActiveFile && fileNames.includes(previousActiveFile) ? previousActiveFile : fileNames[fileNames.length - 1]);
          localStorage.setItem(key, JSON.stringify({ files: updatedFiles, activeFile }));
        } else {
          localStorage.removeItem(key);
        }
        for (const [fileName, content] of pending) baseline.set(fileName, content);
        pending.clear();
        pendingRemovals.clear();
        clearPending = false;
        hasDraft = fileNames.length > 0;
        failed = false;
      } catch {
        failed = true;
        show(removing ? "Could not remove draft" : "Could not save draft", true);
        return;
      }
    }

    if (!failed) {
      const writing = Date.now() - lastEdit < autosaveInterval;
      show(writing && (pending.size || hasDraft) ? "Saving draft" : hasDraft ? "Draft saved" : "");
    }
  }

  window.setInterval(flush, autosaveInterval);
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });

  return {
    restoredFile,
    clear(fileNames?: string[]) {
      const replacedFiles = fileNames && new Set(fileNames);
      for (const file of editableFiles) {
        if (replacedFiles && !replacedFiles.has(file.fileName)) continue;
        baseline.set(file.fileName, file.model.getValue());
        pending.delete(file.fileName);
        if (replacedFiles) pendingRemovals.add(file.fileName);
      }
      if (!pending.size) lastEdit = -Infinity;
      if (!replacedFiles) clearPending = true;
      flush();
    },
  };
}
