import * as monaco from "monaco-editor";
import "./editor";
import { fetchExerciseResource, getExerciseUrlFromQueryString, loadExercise, normalizeSampleSolution, type Exercise } from "./exercise";
import { Files } from "./files";
import { mountFileSelector } from "./file-selector";
import { mountEditorDraft } from "./editor-draft";
import { mountLocalSaves } from "./local-saves";
import Split from "split.js";
import { compile } from "./compile";
import purify from "dompurify";
import { renderMarkdown } from "./markdown";
import { createAgentTools } from "./agent/tools";
import { mountAgentView } from "./agent/view";
import { initThemes } from "./theme";
import { getEditorFontSize, mountSettingsDialog, onEditorFontSizeChange } from "./settings";
import { buildDownload, saveDownload } from "./download";
import { loadPlaygroundUser, showUserName, type PlaygroundUser } from "./user";
import { saveToCloud } from "./cloud-save";

const editor = document.getElementById("editor")! as HTMLDivElement;
const run = document.getElementById("run")! as HTMLButtonElement;
const save = document.getElementById("save")! as HTMLButtonElement;
const backButton = document.getElementById("back")! as HTMLButtonElement;
const loadSolution = document.getElementById("loadSolution")! as HTMLButtonElement;
const iframe = document.getElementById("result-frame")! as HTMLIFrameElement;
const fileSelector = document.getElementById("file-selector")!;
const output = document.getElementById("output-content")! as HTMLPreElement;
const userName = document.getElementById("userName")! as HTMLDivElement;
const spec = document.getElementById("spec")! as HTMLDivElement;
const title = document.getElementById("title")! as HTMLDivElement;
const message = document.getElementById("message")! as HTMLDialogElement;
const clearButton = document.getElementById("output-clear")! as HTMLButtonElement;
const localSaves = document.getElementById("localSaves")! as HTMLButtonElement;
const downloadButton = document.getElementById("download")! as HTMLButtonElement;
const appContainer = document.getElementById("app-container")! as HTMLDivElement;
const viewButtons = [...document.querySelectorAll<HTMLButtonElement>("button[data-view]")];
const hidePreviewButton = document.querySelector<HTMLButtonElement>("#hide-preview")!;
const showPreviewButton = document.querySelector<HTMLButtonElement>("#show-preview")!;
const hideConsoleButton = document.querySelector<HTMLButtonElement>("#hide-console")!;
const showConsoleButton = document.querySelector<HTMLButtonElement>("#show-console")!;

const debugEnviroment = false;

let monacoEditor: monaco.editor.IStandaloneCodeEditor;

type PreviewView = "result" | "spec" | "agent";
type ActiveView = PreviewView | "none";

const narrowScreen = window.matchMedia("(max-width: 767px)");
let lastPreviewView: PreviewView = "result";
let activeView: ActiveView = narrowScreen.matches ? "none" : "result";

function requestEditorLayout() {
  requestAnimationFrame(() => {
    monacoEditor?.layout();
  });
}

function setActiveView(view: ActiveView) {
  activeView = view;
  appContainer.dataset.activeView = activeView;

  for (const button of viewButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.view === view));
  }
  if (view === "none") {
    requestEditorLayout();
  } else {
    lastPreviewView = view;
  }
}

for (const button of viewButtons) {
  button.addEventListener("click", () => setActiveView(button.dataset.view as ActiveView));
}

function collapsePreview() {
  setActiveView("none");
  showPreviewButton.focus();
}

hidePreviewButton.addEventListener("click", collapsePreview);
showPreviewButton.addEventListener("click", () => {
  setActiveView(lastPreviewView);
  hidePreviewButton.focus();
});

function collapseConsole() {
  appContainer.classList.add("console-collapsed");
  showConsoleButton.focus();
}

hideConsoleButton.addEventListener("click", collapseConsole);
showConsoleButton.addEventListener("click", () => {
  appContainer.classList.remove("console-collapsed");
  hideConsoleButton.focus();
});

narrowScreen.addEventListener("change", requestEditorLayout);
setActiveView(activeView);

backButton.addEventListener("click", () => {
  window.location.href = `/main`;
});
clearButton.addEventListener("click", clearOutput);

// Burger menu: on narrow viewports (< 1280px) the collapsible top-bar controls
// live inside #burger-menu, toggled by the burger button.
const burger = document.getElementById("burger")! as HTMLButtonElement;
const burgerMenu = document.getElementById("burger-menu")! as HTMLDivElement;

function setBurgerMenuOpen(open: boolean) {
  burgerMenu.classList.toggle("open", open);
  burger.setAttribute("aria-expanded", String(open));
}

burger.addEventListener("click", (event) => {
  event.stopPropagation();
  setBurgerMenuOpen(!burgerMenu.classList.contains("open"));
});

// Close after activating a menu button.
burgerMenu.addEventListener("click", (event) => {
  if ((event.target as HTMLElement).closest("button")) {
    setBurgerMenuOpen(false);
  }
});

// Close on outside click and on Escape.
document.addEventListener("click", (event) => {
  const target = event.target as Node;
  if (!burgerMenu.contains(target) && target !== burger) {
    setBurgerMenuOpen(false);
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    setBurgerMenuOpen(false);
  }
});

// Settings (theme, editor font size, ...) - independent of the exercise load.
mountSettingsDialog();
initThemes();

const exerciseUrl = getExerciseUrlFromQueryString();

if (!exerciseUrl) {
  message.querySelector('p')!.innerText = `Exercise URL missing in query string`;
  (message.querySelector('#ok')! as HTMLButtonElement).style.display = "none";
  (message.querySelector('#openDefault') as HTMLButtonElement).style.display = "initial";
  (message.querySelector('#openDefault') as HTMLButtonElement).addEventListener("click", () => {
    (message.querySelector('#openDefault') as HTMLButtonElement).style.display = "none";
    window.location.href = `${window.location.href}?exerciseUrl=https://raw.githubusercontent.com/rstropek/ts-web-playground/main/exercises/emptyPlayground.yaml`;
  });
  message.showModal();
}

export const playgroundReady = exerciseUrl
  ? Promise.all([loadExercise(exerciseUrl), loadPlaygroundUser()])
    .then(([exercise, user]) => mountExercise(exercise, exerciseUrl, user))
  : Promise.resolve();

function mountExercise(ex1: Exercise, exerciseUrl: string, user: PlaygroundUser | null | undefined) {
  const files = new Files(ex1);
  const draftOwner = user === null ? null : user?.userId;
  const draft = mountEditorDraft(files, exerciseUrl, draftOwner, document.getElementById("draft-status")!);

  const sampleSolution = normalizeSampleSolution(ex1.sampleSolution);
  if (Object.keys(sampleSolution).length === 0) {
    loadSolution.style.display = "none";
  }

  loadSolution.addEventListener("click", async () => {
    // ask user with an alert if they want to load the sample solution
    if (!confirm("Are you sure you want to load the sample solution? This will replace your changes in the files included in the solution.\n\nTry your very best to solve the exercise yourself before using the sample solution!")) {
      return;
    }

    // Fetch every file of the solution before replacing anything. Otherwise a single
    // broken URL would leave the exercise with a half-loaded solution.
    let solutionContent: [string, string][];
    try {
      solutionContent = await Promise.all(
        Object.entries(sampleSolution).map(async ([fileName, url]) => {
          if (!files.getFile(fileName)) {
            throw new Error(`The sample solution refers to the unknown file ${fileName}.`);
          }

          const response = await fetchExerciseResource(url);
          if (!response.ok) {
            throw new Error(`Could not load the sample solution for ${fileName} (status ${response.status}).`);
          }

          return [fileName, await response.text()] as [string, string];
        })
      );
    } catch (error) {
      showMessage(`Error loading sample solution: ${error instanceof Error ? error.message : error}`);
      return;
    }

    for (const [fileName, content] of solutionContent) {
      files.getFile(fileName)!.replaceContent(content);
    }
    draft.clear(solutionContent.map(([fileName]) => fileName));
  });

  title.innerText = purify.sanitize(ex1.title);
  void renderMarkdown(spec, ex1.descriptionMd, monaco);

  monaco.typescript.typescriptDefaults.setCompilerOptions({
    target: monaco.typescript.ScriptTarget.ESNext,
    allowSyntheticDefaultImports: true,
    //moduleResolution: monaco.typescript.ModuleResolutionKind.NodeJs,
    module: monaco.typescript.ModuleKind.ESNext,
  });

  save.style.display = user?.canSaveToCloud ? "" : "none";
  showUserName(userName, user);

  run.addEventListener("click", runCode);

  save.addEventListener("click", async () => {
    const success = await saveToCloud(files, ex1.title);
    showMessage(success ? `Files saved successfully` : `Error saving files`);
  });

  // Download the student's code: a single editable file as it is, several
  // editable files as a zip archive.
  const editableFiles = files.getEditableFiles();
  if (editableFiles.length === 0) {
    downloadButton.style.display = "none";
  }
  downloadButton.addEventListener("click", async () => {
    const download = buildDownload(
      editableFiles.map((file) => ({ fileName: file.fileName, content: file.model.getValue() })),
      ex1.title
    );
    if (!download) {
      return;
    }

    try {
      await saveDownload(download);
    } catch (error) {
      showMessage(`Error saving ${download.fileName}: ${error instanceof Error ? error.message : error}`);
    }
  });

  const availableFiles = files.getFileNames().map(fileName => files.getFile(fileName)!);
  const initialFile = files.getFile(draft.restoredFile ?? "index.ts") ?? availableFiles[0];
  monacoEditor = monaco.editor.create(editor, {
    model: initialFile?.model ?? null,
    fontSize: getEditorFontSize(),
    automaticLayout: true,
    readOnly: !initialFile?.isEditable,
  });
  onEditorFontSizeChange((fontSize) => monacoEditor.updateOptions({ fontSize }));
  mountAgentView(createAgentTools(files, monaco, ex1.descriptionMd), monaco, user === null);

  const getActiveFile = mountFileSelector(fileSelector, availableFiles, initialFile, (file) => {
    monacoEditor.setModel(file.model);
    monacoEditor.updateOptions({ readOnly: !file.isEditable });
  });
  mountLocalSaves(localSaves, files, getActiveFile, draft.clear);

  // Add custom monaco editor commands
  monacoEditor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
    if (user?.canSaveToCloud) {
      save.click();
    } else {
      localSaves.click();
    }
  });

  monacoEditor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyR, () => {
    run.click();
  });

  async function runCode() {
    const { blobUrl, errorOutput } = await compile(files);
    compilerError(errorOutput);
    iframe.src = blobUrl;
    if (activeView !== "none" || narrowScreen.matches) {
      setActiveView("result");
    }
  }

  mountCollapsibleSplit(editor, document.getElementById("result-area")!, "horizontal", collapsePreview);
  mountCollapsibleSplit(document.getElementById("result")!, output.parentElement!, "vertical", collapseConsole, [80, 20]);
}

function mountCollapsibleSplit(
  first: HTMLElement,
  collapsible: HTMLElement,
  direction: "horizontal" | "vertical",
  collapse: () => void,
  sizes?: number[],
) {
  const horizontal = direction === "horizontal";
  const collapseSize = horizontal
    ? Number.parseFloat(getComputedStyle(collapsible).minWidth)
    : Number.parseFloat(getComputedStyle(appContainer).getPropertyValue("--pane-control-size"));
  const dimension = horizontal ? "width" : "height";
  let sizesBeforeDrag: number[];
  let snappedClosed = false;
  const split = Split([first, collapsible], {
    direction,
    sizes,
    gutterSize: Number.parseFloat(getComputedStyle(appContainer).getPropertyValue("--split-gutter-size")),
    minSize: [horizontal ? 100 : 32, collapseSize],
    snapOffset: [30, 8],
    onDragStart(currentSizes) {
      sizesBeforeDrag = currentSizes;
      snappedClosed = false;
    },
    onDrag(currentSizes) {
      if (snappedClosed || currentSizes[1] >= sizesBeforeDrag[1]) return;

      if (collapsible.getBoundingClientRect()[dimension] <= collapseSize + 1) {
        snappedClosed = true;
        collapse();
      }
    },
    onDragEnd() {
      if (snappedClosed) {
        // Split.js can keep writing sizes until release, even with the pane hidden.
        split.setSizes(sizesBeforeDrag);
      }
    },
  });
}

// Redirect console output to the output field 
// and the original console
const originalConsole = console;
console = {
  ...originalConsole,
  clear(): void {
    clearOutput();
    originalConsole.clear();
  },
  info(...data: any[]): void {
    output.innerHTML += `<div class="info">${data.join(" ")}</div>`;
    originalConsole.info(...data);
  },
  debug(...data: any[]): void {
    if (debugEnviroment || data[0] == "debugEnviromentOvveride") {
      data.shift(); // remove the debugEnviromentOvveride
      output.innerHTML += `<div class="debug">${data.join(" ")}</div>`;
    }
    originalConsole.debug(...data);
  },
  log(...data: any[]): void {
    output.innerHTML += `<div class="log">${data.join(" ")}</div>`;
    originalConsole.log(...data);
  },
  warn(...data: any[]): void {
    output.innerHTML += `<div class="warn">${data.join(" ")}</div>`;
    originalConsole.warn(...data);
  },
  error(...data: any[]): void {
    output.innerHTML += `<div class="error">${data.join(" ")}</div>`;
    originalConsole.error(...data);
  }
};

function compilerError(...data: any[]): void {
  output.innerHTML += `<div class="compiler-error">${data.join(" ")}</div>`;
}

function clearOutput() {
  output.innerHTML = "";
}

const messageOk = message.querySelector('#ok')! as HTMLButtonElement;
messageOk.addEventListener("click", () => message.close());

function showMessage(text: string) {
  message.querySelector('p')!.innerText = text;
  message.showModal();
}

// Listen for console messages from the iframe
window.addEventListener('message', (event) => {
  if (event.origin !== window.location.origin) {
    return;
  }
  if (event.data.type?.startsWith("console.") && event.data.data) {
    const type = event.data.type.split(".")[1];
    switch (type) {
      case "info":
        console.info(...event.data.data);
        break;
      case "debug":
        console.debug("debugEnviromentOvveride", ...event.data.data);
        break;
      case "log":
        console.log(...event.data.data);
        break;
      case "warn":
        console.warn(...event.data.data);
        break;
      case "error":
        console.error(...event.data.data);
        break;
    }
  }
});

// Tests
// console.info("Information message");
// console.debug("Debugging message");
// console.debug("debugEnviromentOvveride", "Debugging message with override");
// console.log("Regular log message");
// console.warn("Warning message");
// console.error("Error message");
// compilerError("Compiler error message");
// console.info("Information message from iframe");
// console.debug("Debugging message from iframe");
// console.log("Regular log message from iframe");
// console.warn("Warning message from iframe");
// console.error("Error message from iframe");
