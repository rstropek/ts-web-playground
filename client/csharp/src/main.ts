import * as monaco from "monaco-editor";
import monacoEditorWorker from "monaco-editor/editor/editor.worker?worker";
import Split from "split.js";
import { mountAgentView } from "../../src/agent/view";
import { saveToCloud } from "../../src/cloud-save";
import { buildDownload, saveDownload } from "../../src/download";
import { mountEditorDraft } from "../../src/editor-draft";
import {
  fetchExerciseResource,
  getExerciseUrlFromQueryString,
  loadExercise,
  normalizeSampleSolution,
  type Exercise,
} from "../../src/exercise";
import { Files } from "../../src/files";
import { mountLocalSaves } from "../../src/local-saves";
import { renderMarkdown } from "../../src/markdown";
import { getEditorFontSize, mountSettingsDialog, onEditorFontSizeChange } from "../../src/settings";
import { initThemes } from "../../src/theme";
import { loadPlaygroundUser, showUserName, type PlaygroundUser } from "../../src/user";
import { createCSharpAgentTools, summarizeCSharpToolCall, type ProgramInfo } from "./agent-tools";
import { mountConsole } from "./console";
import { mountIntelliSense } from "./intellisense";
import { CSharpRunner, type Diagnostic, type RunnerState, type SourceFile } from "./runner";
import { STORAGE_NAMESPACE } from "./storage";

const MAIN_FILE = "Program.cs";
const EMPTY_PLAYGROUND = `${import.meta.env.BASE_URL}samples/empty.yaml`;
const CHECK_DELAY = 600;

self.MonacoEnvironment = { getWorker: () => new monacoEditorWorker() };

function element<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

const app = element("app-container");
const run = element<HTMLButtonElement>("run");
const fileNames = element<HTMLSelectElement>("fileNames");
const save = element<HTMLButtonElement>("save");
const localSaves = element<HTMLButtonElement>("localSaves");
const downloadButton = element<HTMLButtonElement>("download");
const loadSolution = element<HTMLButtonElement>("loadSolution");
const startupStatus = element("startup-status");
const startupProgress = element<HTMLProgressElement>("startup-progress");

type ActiveView = "code" | "result" | "spec" | "agent";

function setActiveView(view: ActiveView) {
  app.dataset.activeView = view;
  for (const name of ["code", "result", "spec", "agent"]) {
    element(`${name}-view-button`).setAttribute("aria-pressed", String(view === name));
  }
  // Code is only a view of its own on narrow screens.
  element("result-selector").classList.toggle("selected", view === "result" || view === "code");
  element("spec-selector").classList.toggle("selected", view === "spec");
  element("agent-selector").classList.toggle("selected", view === "agent");
}

for (const view of ["code", "result", "spec", "agent"] as const) {
  element(`${view}-view-button`).addEventListener("click", () => setActiveView(view));
}
element("result-selector").addEventListener("click", () => setActiveView("result"));
element("spec-selector").addEventListener("click", () => setActiveView("spec"));
element("agent-selector").addEventListener("click", () => setActiveView("agent"));
element("back").addEventListener("click", () => {
  window.location.href = "/csharp";
});
setActiveView(window.matchMedia("(max-width: 767px)").matches ? "code" : "result");

// On narrow screens, the secondary buttons are in a menu.
const burger = element("burger");
const burgerMenu = element("burger-menu");
function setBurgerMenuOpen(open: boolean) {
  burgerMenu.classList.toggle("open", open);
  burger.setAttribute("aria-expanded", String(open));
}
document.addEventListener("click", (event) => {
  setBurgerMenuOpen(event.target === burger && !burgerMenu.classList.contains("open"));
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") setBurgerMenuOpen(false);
});

const message = element<HTMLDialogElement>("message");
element("ok").addEventListener("click", () => message.close());
function showMessage(text: string) {
  message.querySelector("p")!.textContent = text;
  message.showModal();
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** There is no menu that leads here, so the page asks for the exercise itself. */
function askForExercise(error?: string, url = "") {
  const dialog = element<HTMLDialogElement>("openDialog");
  const input = element<HTMLInputElement>("openUrl");
  const errorMessage = element("openError");
  errorMessage.textContent = error ?? "";
  errorMessage.hidden = !error;
  input.value = url;

  const open = (exerciseUrl: string) => {
    window.location.search = `?exerciseUrl=${encodeURIComponent(exerciseUrl)}`;
  };
  element("openForm").addEventListener("submit", (event) => {
    event.preventDefault();
    open(input.value.trim());
  });
  element("openEmpty").addEventListener("click", () => open(EMPTY_PLAYGROUND));
  dialog.addEventListener("cancel", (event) => event.preventDefault());
  dialog.showModal();
}

async function loadCSharpExercise(url: string): Promise<Exercise> {
  const exercise = await loadExercise(url);
  if (!exercise?.files || typeof exercise.files !== "object") {
    throw new Error("This is not an exercise file, or it could not be found.");
  }
  if (!Object.keys(exercise.files).some((name) => name.endsWith(".cs"))) {
    throw new Error("This exercise has no C# files.");
  }
  return exercise;
}

/** The result settles once C# is loaded. */
function mountExercise(
  exercise: Exercise,
  exerciseUrl: string,
  user: PlaygroundUser | null | undefined
): Promise<void> {
  const files = new Files(exercise);
  const draft = mountEditorDraft(files, exerciseUrl, user === null ? null : user?.userId, element("draft-status"));
  mountLocalSaves(localSaves, files, () => files.getFile(fileNames.value), draft.clear, STORAGE_NAMESPACE);

  document.title = `${exercise.title} - C# Playground`;
  element("title").textContent = exercise.title;
  const spec = exercise.descriptionMd ?? "";
  void renderMarkdown(element("spec"), spec, monaco);
  showUserName(element("userName"), user);

  const names = files.getFileNames();
  fileNames.replaceChildren(...names.map((name) => new Option(name, name)));
  fileNames.value = draft.restoredFile
    ?? names.find((name) => name === MAIN_FILE)
    ?? names.find((name) => files.getFile(name)!.isEditable)
    ?? names[0];

  const editor = monaco.editor.create(element("editor"), {
    fontSize: getEditorFontSize(),
    automaticLayout: true,
    // Otherwise, the terminal covers suggestions that are wider than the editor.
    fixedOverflowWidgets: true,
    // Words from the code are no help next to real suggestions.
    wordBasedSuggestions: "off",
  });
  onEditorFontSizeChange((fontSize) => editor.updateOptions({ fontSize }));
  const showSelectedFile = () => {
    const file = files.getFile(fileNames.value)!;
    editor.setModel(file.model);
    editor.updateOptions({ readOnly: !file.isEditable });
  };
  fileNames.addEventListener("change", showSelectedFile);
  showSelectedFile();

  mountSolution(exercise, exerciseUrl, files, draft.clear);
  mountDownload(exercise, files);
  mountCloudSave(exercise, files, user);
  const { runCode, loaded, program } = mountRunner(files, editor);
  mountAgentView(createCSharpAgentTools(files, monaco, spec, program), monaco, user === null, {
    url: "/api/novedu-agent?playground=csharp",
    keyNamespace: STORAGE_NAMESPACE,
    summarizeTool: summarizeCSharpToolCall,
  });

  editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => (save.hidden ? localSaves : save).click());
  editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyR, runCode);

  Split(["#editor", "#result-area"], { direction: "horizontal" });
  return loaded;
}

function mountSolution(
  exercise: Exercise,
  exerciseUrl: string,
  files: Files,
  clearDraft: (fileNames: string[]) => void
) {
  const baseUrl = new URL(exerciseUrl, window.location.href);
  const solution = Object.entries(normalizeSampleSolution(exercise.sampleSolution, MAIN_FILE));
  loadSolution.hidden = solution.length === 0;
  loadSolution.addEventListener("click", async () => {
    if (!confirm("Are you sure you want to load the sample solution? This will replace your changes in the files included in the solution.\n\nTry your very best to solve the exercise yourself before using the sample solution!")) {
      return;
    }

    try {
      // Fetch everything first, a broken URL must not leave half a solution behind.
      const contents = await Promise.all(solution.map(async ([fileName, url]) => {
        if (!files.getFile(fileName)) {
          throw new Error(`The sample solution refers to the unknown file ${fileName}.`);
        }
        const response = await fetchExerciseResource(new URL(url, baseUrl).href);
        if (!response.ok) {
          throw new Error(`Could not load the sample solution for ${fileName} (status ${response.status}).`);
        }
        return [fileName, await response.text()] as const;
      }));
      for (const [fileName, content] of contents) {
        files.getFile(fileName)!.replaceContent(content);
      }
      clearDraft(contents.map(([fileName]) => fileName));
    } catch (error) {
      showMessage(`Error loading sample solution: ${errorText(error)}`);
    }
  });
}

function mountCloudSave(exercise: Exercise, files: Files, user: PlaygroundUser | null | undefined) {
  save.hidden = !user?.canSaveToCloud;
  save.addEventListener("click", async () => {
    const success = await saveToCloud(files, exercise.title, "/csharp/save").catch(() => false);
    showMessage(success ? "Files saved successfully" : "Error saving files");
  });
}

function mountDownload(exercise: Exercise, files: Files) {
  const editableFiles = files.getEditableFiles();
  downloadButton.hidden = editableFiles.length === 0;
  downloadButton.addEventListener("click", async () => {
    const download = buildDownload(
      editableFiles.map((file) => ({ fileName: file.fileName, content: file.model.getValue() })),
      exercise.title
    );
    if (!download) return;

    try {
      await saveDownload(download);
    } catch (error) {
      showMessage(`Error saving ${download.fileName}: ${errorText(error)}`);
    }
  });
}

/** The result runs the current code, settles once C# is loaded, and tells the agent about the program. */
function mountRunner(
  files: Files,
  editor: monaco.editor.IStandaloneCodeEditor
): { runCode: () => void; loaded: Promise<void>; program: ProgramInfo } {
  let state: RunnerState = "loading";
  let lastDiagnostics: Diagnostic[] = [];
  /** The code of the last run. */
  let lastRun: string | undefined;
  // The runner also loads again after Stop. By then, these two have no effect any more.
  let onLoaded!: () => void;
  let onLoadFailed!: (error: Error) => void;
  const loaded = new Promise<void>((resolve, reject) => {
    onLoaded = resolve;
    onLoadFailed = reject;
  });

  const runner = new CSharpRunner({
    onStateChange(newState) {
      state = newState;
      run.disabled = state === "loading" || state === "failed";
      run.textContent = { loading: "Loading…", ready: "Run", running: "Stop", failed: "Unavailable" }[state];
      run.classList.toggle("running", state === "running");
      if (state === "ready") {
        onLoaded();
        check();
      }
    },
    onProgress(loadedFiles, totalFiles) {
      if (state !== "loading" || totalFiles === 0) return;
      const progress = loadedFiles / totalFiles;
      run.textContent = `Loading ${Math.round(progress * 100)}%`;
      // The runtime finds more files as it goes, which must not move the bar back.
      startupProgress.value = Math.max(startupProgress.value, progress);
    },
    onOutput: (text, done) => terminal.write(text, done),
    onFinished({ diagnostics, started, exception }) {
      showMarkers(diagnostics);
      terminal.endLine(() => {
        if (!started) {
          terminal.error(diagnostics.filter((d) => d.severity === "error").map(formatDiagnostic).join("\n"));
          editor.focus();
        } else if (exception) {
          terminal.error(`Unhandled exception. ${exception}`);
        } else {
          terminal.note("Program finished.");
        }
      });
    },
    onCrashed(exitCode, text) {
      terminal.endLine(() => {
        if (exitCode !== undefined) {
          terminal.note(`Program finished with exit code ${exitCode}.`);
        } else {
          terminal.error(`The program was terminated: ${text}`);
        }
      });
    },
    onLoadError(text) {
      terminal.error(`C# could not be loaded. Please reload the page.\n${text}`);
      onLoadFailed(new Error(text));
    },
    onChecked: showMarkers,
  });

  const stop = () => {
    if (state !== "running") return;
    runner.stop();
    terminal.endLine(() => terminal.note("Program stopped."));
  };

  function currentFiles(): SourceFile[] {
    return files.getFileNames().map((name) => ({ name, content: files.getFile(name)!.model.getValue() }));
  }

  function check() {
    runner.check(currentFiles());
  }

  function showMarkers(diagnostics: Diagnostic[]) {
    lastDiagnostics = diagnostics;
    for (const name of files.getFileNames()) {
      monaco.editor.setModelMarkers(
        files.getFile(name)!.model,
        "csharp",
        diagnostics.filter((d) => d.file === name).map((d) => ({
          severity: d.severity === "error" ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
          code: d.id,
          message: d.message,
          startLineNumber: d.startLine,
          startColumn: d.startColumn,
          endLineNumber: d.endLine,
          endColumn: d.endColumn,
        }))
      );
    }
  }

  const runCode = () => {
    if (state !== "ready") return;
    setActiveView("result");
    terminal.reset();
    // Not only once the program starts. Until then, Enter would press the button
    // that says Stop by now.
    terminal.focus();
    const sourceFiles = currentFiles();
    lastRun = JSON.stringify(sourceFiles);
    runner.run(sourceFiles);
  };

  const terminal = mountConsole(element("terminal"), {
    onInput: (data) => runner.sendInput(data),
    onInterrupt: stop,
    onResize: (columns, rows) => runner.resize(columns, rows),
  });
  startupStatus.textContent = "Loading C#…";
  runner.start();
  mountIntelliSense(files, runner, currentFiles);

  let checkTimer: number | undefined;
  for (const file of files.getEditableFiles()) {
    file.model.onDidChangeContent(() => {
      window.clearTimeout(checkTimer);
      checkTimer = window.setTimeout(check, CHECK_DELAY);
    });
  }

  run.addEventListener("click", () => (state === "running" ? stop() : runCode()));
  const program: ProgramInfo = {
    getDiagnostics: () => lastDiagnostics,
    getConsoleOutput: async () => ({
      status: lastRun === undefined ? "not started" : state === "running" ? "running" : "ended",
      code_changed_since_run: lastRun !== undefined && lastRun !== JSON.stringify(currentFiles()),
      output: await terminal.getText(),
    }),
  };
  return { runCode, loaded, program };
}

function formatDiagnostic(d: Diagnostic): string {
  const position = d.file ? `${d.file}(${d.startLine},${d.startColumn}): ` : "";
  return `${position}${d.severity} ${d.id}: ${d.message}`;
}

async function startPlayground() {
  mountSettingsDialog();
  initThemes();

  if (!window.crossOriginIsolated) {
    showMessage("This browser or address does not support running C#. Use a current browser and open the page via https or localhost.");
    return;
  }

  const exerciseUrl = getExerciseUrlFromQueryString();
  if (!exerciseUrl) {
    askForExercise();
    return;
  }

  let loaded: Promise<void>;
  try {
    const [exercise, user] = await Promise.all([loadCSharpExercise(exerciseUrl), loadPlaygroundUser()]);
    loaded = mountExercise(exercise, exerciseUrl, user);
  } catch (error) {
    console.error(error);
    askForExercise(`Could not open the exercise: ${errorText(error)}`, exerciseUrl);
    return;
  }
  await loaded;
}

/** Until then, startup.ts shows the loading screen. Rejects if C# cannot be loaded. */
export const playgroundReady = startPlayground();
