import * as monaco from "monaco-editor";
import "./editor";
import { fetchExerciseResource, getExerciseUrlFromQueryString, loadExercise, normalizeSampleSolution, type Exercise } from "./exercise";
import { Files } from "./files";
import { mountEditorDraft } from "./editor-draft";
import { mountLocalSaves } from "./local-saves";
import Split from "split.js";
import { compile } from "./compile";
import purify from "dompurify";
import { renderMarkdownToHtml } from "./markdown";
import { mountAgentView } from "./agent/view";
import { initThemes } from "./theme";
import { getEditorFontSize, mountSettingsDialog, onEditorFontSizeChange } from "./settings";
import { buildDownload, saveDownload } from "./download";

const editor = document.getElementById("editor")! as HTMLDivElement;
const run = document.getElementById("run")! as HTMLButtonElement;
const save = document.getElementById("save")! as HTMLButtonElement;
const backButton = document.getElementById("back")! as HTMLButtonElement;
const loadSolution = document.getElementById("loadSolution")! as HTMLButtonElement;
const iframe = document.getElementById("result-frame")! as HTMLIFrameElement;
const fileNames = document.getElementById("fileNames")! as HTMLSelectElement;
const output = document.getElementById("output-content")! as HTMLPreElement;
const userName = document.getElementById("userName")! as HTMLDivElement;
const resultSelector = document.getElementById(
  "result-selector"
)! as HTMLDivElement;
const specSelector = document.getElementById(
  "spec-selector"
)! as HTMLDivElement;
const agentSelector = document.getElementById(
  "agent-selector"
)! as HTMLDivElement;
const spec = document.getElementById("spec")! as HTMLDivElement;
const title = document.getElementById("title")! as HTMLDivElement;
const message = document.getElementById("message")! as HTMLDialogElement;
const clearButton = document.getElementById("output-clear")! as HTMLButtonElement;
const localSaves = document.getElementById("localSaves")! as HTMLButtonElement;
const downloadButton = document.getElementById("download")! as HTMLButtonElement;
const appContainer = document.getElementById("app-container")! as HTMLDivElement;
const codeViewButton = document.getElementById(
  "code-view-button"
)! as HTMLButtonElement;
const resultViewButton = document.getElementById(
  "result-view-button"
)! as HTMLButtonElement;
const specViewButton = document.getElementById(
  "spec-view-button"
)! as HTMLButtonElement;
const agentViewButton = document.getElementById(
  "agent-view-button"
)! as HTMLButtonElement;

const debugEnviroment = false;

let monacoEditor: monaco.editor.IStandaloneCodeEditor;

type ActiveView = "code" | "result" | "spec" | "agent";

const narrowScreen = window.matchMedia("(max-width: 767px)");
let activeView: ActiveView = narrowScreen.matches ? "code" : "result";

function requestEditorLayout() {
  requestAnimationFrame(() => {
    monacoEditor?.layout();
  });
}

function setActiveView(view: ActiveView) {
  activeView = view;
  appContainer.dataset.activeView = activeView;

  codeViewButton.setAttribute("aria-pressed", String(view === "code"));
  resultViewButton.setAttribute("aria-pressed", String(view === "result"));
  specViewButton.setAttribute("aria-pressed", String(view === "spec"));
  agentViewButton.setAttribute("aria-pressed", String(view === "agent"));

  // Code is only a separate view on narrow screens. On desktop, the right
  // pane continues to show Result until Spec is selected.
  resultSelector.classList.toggle("selected", view === "result" || view === "code");
  specSelector.classList.toggle("selected", view === "spec");
  agentSelector.classList.toggle("selected", view === "agent");

  if (view === "code") {
    requestEditorLayout();
  }
}

codeViewButton.addEventListener("click", () => setActiveView("code"));
resultViewButton.addEventListener("click", () => setActiveView("result"));
specViewButton.addEventListener("click", () => setActiveView("spec"));
agentViewButton.addEventListener("click", () => setActiveView("agent"));

narrowScreen.addEventListener("change", requestEditorLayout);
setActiveView(activeView);

resultSelector.addEventListener("click", () => {
  setActiveView("result");
});
specSelector.addEventListener("click", () => {
  setActiveView("spec");
});
agentSelector.addEventListener("click", () => {
  setActiveView("agent");
});

// The API key form is part of the initial markup, but its real submit handler
// is only attached once the exercise has been loaded (mountAgentView). Without
// this guard, submitting earlier would do a native GET and leak the API key
// into the URL, the browser history, and the server logs.
document.getElementById("agent-key-form")!.addEventListener("submit", (event) => {
  event.preventDefault();
});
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

type PlaygroundUser = {
  userId: string;
  firstName?: string;
  repository?: string;
  canSaveToCloud: boolean;
};

async function loadPlaygroundUser(): Promise<PlaygroundUser | null | undefined> {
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

export const playgroundReady = exerciseUrl
  ? Promise.all([loadExercise(exerciseUrl), loadPlaygroundUser()])
    .then(([exercise, user]) => mountExercise(exercise, exerciseUrl, user))
  : Promise.resolve();

function mountExercise(ex1: Exercise, exerciseUrl: string, user: PlaygroundUser | null | undefined) {
  const files = new Files(ex1);
  const draftOwner = user === null ? null : user?.userId;
  const draft = mountEditorDraft(files, exerciseUrl, draftOwner, document.getElementById("draft-status")!);
  const initialFileName = draft.restoredFile ?? "index.ts";
  mountLocalSaves(localSaves, files, fileNames, draft.clear);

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
  spec.innerHTML = renderMarkdownToHtml(ex1.descriptionMd);

  monaco.typescript.typescriptDefaults.setCompilerOptions({
    target: monaco.typescript.ScriptTarget.ESNext,
    allowSyntheticDefaultImports: true,
    //moduleResolution: monaco.typescript.ModuleResolutionKind.NodeJs,
    module: monaco.typescript.ModuleKind.ESNext,
  });

  save.style.display = user?.canSaveToCloud ? "" : "none";
  if (user?.firstName && user.repository) {
    const repositoryLink = document.createElement("a");
    repositoryLink.target = "_blank";
    repositoryLink.href = `https://github.com/Teaching-HTL-Leonding/${encodeURIComponent(user.repository)}`;
    repositoryLink.textContent = user.firstName;
    userName.replaceChildren(repositoryLink);
  } else {
    userName.textContent = user?.firstName ?? "Anonymous";
  }

  run.addEventListener("click", runCode);

  save.addEventListener("click", async () => {
    let success = true;
    for (const file of files.getEditableFiles()) {
      const result = await fetch("/github/exercise/save", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: ex1.title,
          fileName: file.fileName,
          content: file.model.getValue(),
        }),
      });
      if (!result.ok) {
        success = false;
        break;
      }
    }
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

  for (const fileName of files.getFileNames()) {
    const option = document.createElement("option");
    option.value = fileName;
    option.text = fileName;
    fileNames.appendChild(option);
  }

  const initialFile = files.getFile(initialFileName);
  fileNames.value = initialFileName;
  monacoEditor = monaco.editor.create(editor, {
    model: initialFile!.model,
    fontSize: getEditorFontSize(),
    automaticLayout: true,
    readOnly: !initialFile?.isEditable,
  });
  onEditorFontSizeChange((fontSize) => monacoEditor.updateOptions({ fontSize }));
  mountAgentView(files, monaco, ex1.descriptionMd);

  fileNames.addEventListener("change", function () {
    const fileName = fileNames.value;
    const model = files.getFile(fileName)!.model;
    monacoEditor.setModel(model);
    monacoEditor.updateOptions({
      readOnly: !files.getFile(fileName)!.isEditable,
    });
  });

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
    setActiveView("result");
  }

  Split(["#editor", "#result-area"], { direction: "horizontal" });
  Split(["#result", "#output"], {
    direction: "vertical",
    minSize: [10, 10],
    sizes: [80, 20],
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
