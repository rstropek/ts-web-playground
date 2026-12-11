import { afterEach, expect, it, vi } from "vitest";
import { mountEditorDraft } from "./editor-draft";
import { Files } from "./files";

vi.mock("monaco-editor", () => ({
  Uri: { parse: (uri: string) => uri },
  editor: {
    createModel: (content: string) => {
      const listeners: ((event: { isFlush: boolean }) => void)[] = [];
      const update = (value: string, isFlush: boolean) => {
        content = value;
        listeners.forEach((listener) => listener({ isFlush }));
      };
      return {
        getValue: () => content,
        setValue: (value: string) => update(value, true),
        onDidChangeContent: (listener: (event: { isFlush: boolean }) => void) => listeners.push(listener),
        edit: (value: string) => update(value, false),
      };
    },
  },
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("writes changed files on the one-second tick and restores them on reopening", () => {
  const { setItem } = setupBrowser();
  const files = createFiles();
  mountDraft(files);

  edit(files, "index.ts", "first draft");
  edit(files, "helper.ts", "");
  vi.advanceTimersByTime(999);
  expect(setItem).not.toHaveBeenCalled();

  vi.advanceTimersByTime(1);
  expect(setItem).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(2000);
  expect(setItem).toHaveBeenCalledTimes(1);

  const reopened = createFiles();
  expect(mountDraft(reopened).restoredFile).toBe("helper.ts");
  expect(reopened.getFile("index.ts")?.model.getValue()).toBe("first draft");
  expect(reopened.getFile("helper.ts")?.model.getValue()).toBe("");
  expect(mountDraft(createFiles(), "exercise-b").restoredFile).toBeUndefined();
});

it("ignores model resets, read-only files, and edits undone before the tick", () => {
  const { setItem } = setupBrowser();
  const files = createFiles();
  mountDraft(files);

  files.getFile("helper.ts")?.replaceContent("sample solution");
  edit(files, "index.html", "ignored");
  edit(files, "index.ts", "temporary edit");
  edit(files, "index.ts", "starter");
  vi.advanceTimersByTime(1000);
  expect(setItem).not.toHaveBeenCalled();
});

it.each(["pagehide", "visibilitychange"])("flushes pending edits on %s before the timer fires", (event) => {
  const { browserWindow, browserDocument } = setupBrowser();
  const files = createFiles();
  mountDraft(files);
  edit(files, "index.ts", "last keystroke");

  browserDocument.visibilityState = "hidden";
  const target = event === "pagehide" ? browserWindow : browserDocument;
  target.dispatchEvent(new Event(event));

  const reopened = createFiles();
  expect(mountDraft(reopened).restoredFile).toBe("index.ts");
  expect(reopened.getFile("index.ts")?.model.getValue()).toBe("last keystroke");
});

it("retries a draft when the storage write fails", () => {
  const { setItem } = setupBrowser();
  setItem.mockImplementationOnce(() => { throw new Error("storage full"); });
  const files = createFiles();
  const indicator = draftIndicator();
  mountDraft(files, "exercise-a", "student-a", indicator);
  edit(files, "index.ts", "unsaved work");

  expect(indicator.element.textContent).toBe("Saving draft");
  vi.advanceTimersByTime(1000);
  expect(indicator.element.textContent).toBe("Could not save draft");
  expect(indicator.toggle).toHaveBeenLastCalledWith("draft-error", true);
  vi.advanceTimersByTime(1000);
  expect(indicator.element.textContent).toBe("Draft saved");
  expect(indicator.toggle).toHaveBeenLastCalledWith("draft-error", false);

  const reopened = createFiles();
  expect(mountDraft(reopened).restoredFile).toBe("index.ts");
  expect(reopened.getFile("index.ts")?.model.getValue()).toBe("unsaved work");
});

it("keeps the saving status while changes continue across a save tick", () => {
  const { setItem } = setupBrowser();
  const files = createFiles();
  const indicator = draftIndicator();
  mountDraft(files, "exercise-a", "student-a", indicator);

  vi.advanceTimersByTime(500);
  edit(files, "index.ts", "typing");
  vi.advanceTimersByTime(500);
  expect(setItem).toHaveBeenCalledOnce();
  expect(indicator.element.textContent).toBe("Saving draft");
  vi.advanceTimersByTime(1000);
  expect(indicator.element.textContent).toBe("Draft saved");
});

it("isolates drafts by account and skips unscoped drafts", () => {
  const { setItem } = setupBrowser();
  setItem("playground_draft_exercise-a:file:index.ts", "unscoped work");
  const firstStudent = createFiles();
  mountDraft(firstStudent);
  expect(firstStudent.getFile("index.ts")?.model.getValue()).toBe("starter");
  edit(firstStudent, "index.ts", "first student's draft");
  vi.advanceTimersByTime(1000);

  for (const owner of ["student-b", null, undefined]) {
    const anotherUser = createFiles();
    mountEditorDraft(anotherUser, "exercise-a", owner, draftIndicator().element);
    expect(anotherUser.getFile("index.ts")?.model.getValue()).toBe("starter");
  }
  const reopened = createFiles();
  mountDraft(reopened);
  expect(reopened.getFile("index.ts")?.model.getValue()).toBe("first student's draft");
});

it("removes both the stored draft and pending edits when a named save is loaded", () => {
  const { browserWindow } = setupBrowser();
  const files = createFiles();
  const indicator = draftIndicator();
  const draft = mountDraft(files, "exercise-a", "student-a", indicator);
  edit(files, "index.ts", "autosaved draft");
  vi.advanceTimersByTime(1000);
  edit(files, "helper.ts", "pending");

  files.getFile("index.ts")?.replaceContent("named save");
  draft.clear();
  browserWindow.dispatchEvent(new Event("pagehide"));

  expect(indicator.element.textContent).toBe("");
  expect(files.getFile("index.ts")?.model.getValue()).toBe("named save");
  const reopened = createFiles();
  expect(mountDraft(reopened).restoredFile).toBeUndefined();
  expect(reopened.getFile("index.ts")?.model.getValue()).toBe("starter");
  expect(reopened.getFile("helper.ts")?.model.getValue()).toBe("helper");
});

it("discards only the files replaced by a sample solution", () => {
  const { browserWindow } = setupBrowser();
  const files = createFiles();
  const indicator = draftIndicator();
  const draft = mountDraft(files, "exercise-a", "student-a", indicator);

  edit(files, "helper.ts", "keep my helper");
  edit(files, "index.ts", "old saved entry");
  vi.advanceTimersByTime(1000);
  edit(files, "index.ts", "old pending entry");
  files.getFile("index.ts")?.replaceContent("sample solution");
  draft.clear(["index.ts"]);
  browserWindow.dispatchEvent(new Event("pagehide"));

  const reopened = createFiles();
  expect(indicator.element.textContent).toBe("Draft saved");
  expect(mountDraft(reopened).restoredFile).toBe("helper.ts");
  expect(reopened.getFile("index.ts")?.model.getValue()).toBe("starter");
  expect(reopened.getFile("helper.ts")?.model.getValue()).toBe("keep my helper");
});

it("retries removing a draft for a file replaced by a sample solution", () => {
  const { removeItem } = setupBrowser();
  const files = createFiles();
  const indicator = draftIndicator();
  const draft = mountDraft(files, "exercise-a", "student-a", indicator);

  edit(files, "index.ts", "old draft");
  vi.advanceTimersByTime(1000);
  removeItem.mockImplementationOnce(() => { throw new Error("storage blocked"); });
  files.getFile("index.ts")?.replaceContent("sample solution");
  draft.clear(["index.ts"]);
  expect(indicator.element.textContent).toBe("Could not remove draft");

  vi.advanceTimersByTime(1000);
  expect(indicator.element.textContent).toBe("");
  expect(mountDraft(createFiles()).restoredFile).toBeUndefined();
});

function mountDraft(files: Files, exercise = "exercise-a", owner: string | null | undefined = "student-a", indicator = draftIndicator()) {
  return mountEditorDraft(files, exercise, owner, indicator.element);
}

function draftIndicator() {
  const toggle = vi.fn();
  const element = { textContent: "", classList: { toggle } } as unknown as HTMLElement;
  return { element, toggle };
}

function createFiles() {
  return new Files({
    title: "Test exercise",
    descriptionMd: "",
    files: {
      "index.ts": { content: "starter", isEditable: true },
      "helper.ts": { content: "helper", isEditable: true },
      "index.html": { content: "<html>", isEditable: false },
    },
  });
}

function edit(files: Files, fileName: string, value: string) {
  const model = files.getFile(fileName)!.model as unknown as { edit(content: string): void };
  model.edit(value);
}

function setupBrowser() {
  vi.useFakeTimers();
  const values = new Map<string, string>();
  const setItem = vi.fn((key: string, value: string) => { values.set(key, value); });
  const removeItem = vi.fn((key: string) => { values.delete(key); });
  const browserWindow = Object.assign(new EventTarget(), { setInterval });
  const browserDocument = Object.assign(new EventTarget(), { visibilityState: "visible" });
  vi.stubGlobal("window", browserWindow);
  vi.stubGlobal("document", browserDocument);
  vi.stubGlobal("localStorage", { getItem: (key: string) => values.get(key) ?? null, setItem, removeItem });
  return { setItem, removeItem, browserWindow, browserDocument };
}
