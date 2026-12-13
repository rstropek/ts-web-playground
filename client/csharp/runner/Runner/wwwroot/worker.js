// Web worker that hosts the .NET runtime. Plain JavaScript on purpose: it is
// published together with the runtime and never goes through Vite.
//
// The worker blocks while a student program runs or waits for input, so it
// cannot receive messages. Input therefore arrives through shared memory, whose
// layout must match ../../../src/runner.ts.
import { dotnet } from "./_framework/dotnet.js";

const INPUT_HEAD = 0; // written by the page
const INPUT_TAIL = 1; // written by this worker
const OUTPUT_DONE = 2; // number of outputs the page has displayed
const COLUMNS = 3;
const ROWS = 4;
const HEADER_LENGTH = 8;

// An endless loop with Console.WriteLine must not flood the page. Once this many
// outputs are waiting to be displayed, the program has to wait, too.
const MAX_PENDING_OUTPUTS = 500;

let header;
let input;
let outputCount = 0;

// Some programs take the whole runtime down, e.g. with a stack overflow or with
// Environment.Exit. The page has to start a new worker then.
function reportCrash(error) {
  const exitCode = typeof error?.status === "number" ? error.status : undefined;
  postMessage({ type: "crashed", exitCode, message: String(error?.message ?? error) });
}

// For exceptions nobody can catch (stack overflow, async void), the console is
// the only place where the runtime tells the reason, and sometimes the only sign
// that it is gone: "Unhandled Exception:", followed by a line with the exception.
const originalError = console.error;
let exceptionFollows = false;
console.error = (...data) => {
  originalError(...data);
  const text = String(data[0] ?? "").trim();
  if (exceptionFollows && text) {
    exceptionFollows = false;
    reportCrash(text);
  } else if (text === "Unhandled Exception:") {
    exceptionFollows = true;
  }
};
self.addEventListener("error", (event) => {
  event.preventDefault();
  reportCrash(event.error ?? event.message);
});
self.addEventListener("unhandledrejection", (event) => {
  event.preventDefault();
  reportCrash(event.reason);
});

const { setModuleImports, getAssemblyExports, getConfig, runMain, INTERNAL } = await dotnet
  .withModuleConfig({
    onDownloadResourceProgress: (loaded, total) => postMessage({ type: "progress", loaded, total }),
  })
  .create();

setModuleImports("terminal", {
  compiled: (diagnostics) => postMessage({ type: "compiled", diagnostics: JSON.parse(diagnostics) }),
  write(text) {
    postMessage({ type: "output", text });
    outputCount++;
    let done;
    while (outputCount - (done = Atomics.load(header, OUTPUT_DONE)) >= MAX_PENDING_OUTPUTS) {
      Atomics.wait(header, OUTPUT_DONE, done);
    }
  },
  readUnit(block) {
    const tail = Atomics.load(header, INPUT_TAIL);
    if (Atomics.load(header, INPUT_HEAD) === tail) {
      if (!block) {
        return -1;
      }
      Atomics.wait(header, INPUT_HEAD, tail);
    }
    const unit = input[tail];
    Atomics.store(header, INPUT_TAIL, (tail + 1) % input.length);
    return unit;
  },
  columns: () => Atomics.load(header, COLUMNS),
  rows: () => Atomics.load(header, ROWS),
});

await runMain();
const { Host } = await getAssemblyExports(getConfig().mainAssemblyName);

// Programs can already run while this is still loading. Without it, e.g. after a
// network error, everything but the suggestions works.
async function startIntelliSense() {
  try {
    const assemblies = getConfig().resources.lazyAssembly;
    await Promise.all(assemblies.map(({ virtualPath }) => INTERNAL.loadLazyAssembly(virtualPath)));
    Host.StartIntelliSense();
    postMessage({ type: "intelliSenseReady" });
    await Host.WarmUpIntelliSense();
  } catch (error) {
    console.warn("IntelliSense is not available.", error);
  }
}

async function answer({ id, method, args }) {
  let result = null;
  try {
    result = JSON.parse(await Host[method](...args));
  } catch (error) {
    console.warn(`${method} failed.`, error);
  }
  postMessage({ type: "answer", id, result });
}

self.addEventListener("message", async ({ data }) => {
  switch (data.type) {
    case "init":
      header = new Int32Array(data.shared, 0, HEADER_LENGTH);
      input = new Uint16Array(data.shared, header.byteLength);
      startIntelliSense();
      break;
    case "ask":
      answer(data);
      break;
    case "check":
      postMessage({ type: "checked", id: data.id, diagnostics: JSON.parse(Host.Check(data.fileNames, data.contents)) });
      break;
    case "run":
      postMessage({ type: "finished", ...JSON.parse(await Host.Run(data.fileNames, data.contents)) });
      break;
  }
});
postMessage({ type: "ready" });
