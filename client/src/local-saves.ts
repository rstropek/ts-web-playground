import type { EditorFile, Files } from "./files";

function readSnapshot(value: string): [string, string][] {
  const snapshot: unknown = JSON.parse(value);
  if (snapshot === null || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    throw new Error("Invalid local save");
  }
  const entries: [string, unknown][] = Object.entries(snapshot);
  if (!entries.every((entry): entry is [string, string] => typeof entry[1] === "string")) {
    throw new Error("Invalid file contents in local save");
  }
  return entries;
}

export function mountLocalSaves(
  openButton: HTMLButtonElement,
  files: Files,
  getActiveFile: () => EditorFile | undefined,
  onLoad: (restoredFiles: string[]) => void,
  /** Keeps the saves of another playground on the same origin apart. */
  namespace = ""
) {
  // Legacy values are arbitrary source text and may themselves be valid JSON.
  const legacyPrefix = `${namespace}code_`;
  const savePrefix = `${namespace}playground_save_`;
  const dialog = document.getElementById("saveDialog") as HTMLDialogElement;
  const saves = document.getElementById("localSaveSelect") as HTMLSelectElement;
  const nameInput = document.getElementById("localSaveName") as HTMLInputElement;
  const status = document.getElementById("localSaveStatus")!;

  function refreshSaves(selectedName = saves.value) {
    const names = new Set<string>();
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (key?.startsWith(savePrefix)) {
        names.add(key.slice(savePrefix.length));
      } else if (key?.startsWith(legacyPrefix)) {
        names.add(key.slice(legacyPrefix.length));
      }
    }
    saves.replaceChildren(...Array.from(names, (name) => new Option(name, name)));
    if (names.has(selectedName)) {
      saves.value = selectedName;
    }
  }

  openButton.addEventListener("click", () => {
    status.textContent = "";
    try {
      refreshSaves();
    } catch {
      saves.replaceChildren();
      status.textContent = "Local saves are unavailable in this browser.";
    }
    dialog.showModal();
  });

  document.getElementById("saveLocalSave")!.addEventListener("click", () => {
    const name = nameInput.value;
    if (!name.trim()) {
      status.textContent = "Enter a name for your save.";
      return;
    }
    const editableFiles = files.getEditableFiles();
    if (!editableFiles.length) {
      status.textContent = "This exercise has no editable files to save.";
      return;
    }
    const snapshot = Object.fromEntries(editableFiles.map((file) => [file.fileName, file.model.getValue()]));
    try {
      // Write the entire snapshot in one operation so a failed write preserves the previous save.
      localStorage.setItem(savePrefix + name, JSON.stringify(snapshot));
      refreshSaves(name);
      status.textContent = "Files saved.";
    } catch {
      status.textContent = "Could not save your files in this browser.";
    }
  });

  document.getElementById("loadLocalSave")!.addEventListener("click", () => {
    const name = saves.value;
    if (!name) return;

    try {
      const snapshot = localStorage.getItem(savePrefix + name);
      if (snapshot === null) {
        const content = localStorage.getItem(legacyPrefix + name);
        const file = getActiveFile();
        if (content === null) {
          status.textContent = "This save could not be found.";
        } else if (!file?.isEditable) {
          status.textContent = "Select an editable file to load this single-file save.";
        } else {
          file.replaceContent(content);
          onLoad([file.fileName]);
          status.textContent = "Single-file save loaded into the selected file.";
        }
        return;
      }

      const entries = readSnapshot(snapshot);
      const restoredFiles: string[] = [];
      for (const [fileName, content] of entries) {
        const file = files.getFile(fileName);
        if (file?.isEditable) {
          file.replaceContent(content);
          restoredFiles.push(fileName);
        }
      }
      const restored = restoredFiles.length;
      if (restored > 0) onLoad(restoredFiles);
      if (restored === 0) {
        status.textContent = "This save has no matching editable files.";
      } else if (restored < entries.length) {
        status.textContent = `Loaded ${restored} of ${entries.length} files. Some files are missing or read-only.`;
      } else {
        status.textContent = "Files loaded.";
      }
    } catch {
      status.textContent = "Could not load this save.";
    }
  });

  document.getElementById("deleteLocalSave")!.addEventListener("click", () => {
    const name = saves.value;
    if (!name) return;

    try {
      // An older save can have the same name as a snapshot created later.
      localStorage.removeItem(legacyPrefix + name);
      localStorage.removeItem(savePrefix + name);
      refreshSaves();
      status.textContent = "Save deleted.";
    } catch {
      status.textContent = "Could not delete this save.";
    }
  });

  document.getElementById("cancelSave")!.addEventListener("click", () => dialog.close());
}
