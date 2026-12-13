export type Diagnostic = {
  file: string;
  id: string;
  severity: "error" | "warning";
  message: string;
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
};

export type SourceFile = { name: string; content: string };

export type RunResult = {
  diagnostics: Diagnostic[];
  /** False if the program could not be compiled. */
  started: boolean;
  exception: string | null;
};

type WorkerMessage =
  | { type: "progress"; loaded: number; total: number }
  | { type: "ready" }
  | { type: "output"; text: string }
  | { type: "checked"; id: number; diagnostics: Diagnostic[] }
  | { type: "compiled"; diagnostics: Diagnostic[] }
  | ({ type: "finished" } & RunResult)
  | { type: "intelliSenseReady" }
  | { type: "answer"; id: number; result: unknown }
  | { type: "crashed"; exitCode?: number; message: string };

export type RunnerState = "loading" | "ready" | "running" | "failed";

export type RunnerCallbacks = {
  onStateChange(state: RunnerState): void;
  onProgress(loaded: number, total: number): void;
  /** Call _done_ once the text is displayed. A program that prints faster has to wait. */
  onOutput(text: string, done: () => void): void;
  onFinished(result: RunResult): void;
  /** The program took the .NET runtime down, e.g. with a stack overflow or Environment.Exit. */
  onCrashed(exitCode: number | undefined, message: string): void;
  onLoadError(message: string): void;
  onChecked(diagnostics: Diagnostic[]): void;
};

// Layout of the shared memory, must match ../runner/Runner/wwwroot/worker.js.
const INPUT_HEAD = 0;
const INPUT_TAIL = 1;
const OUTPUT_DONE = 2;
const COLUMNS = 3;
const ROWS = 4;
const HEADER_LENGTH = 8;
const INPUT_CAPACITY = 16384;

const WORKER_URL = `${import.meta.env.BASE_URL}runner/worker.js`;

/**
 * Compiles and runs C# in a web worker. Stopping a program means discarding the
 * worker, which works for endless loops as well.
 */
export class CSharpRunner {
  private state: RunnerState = "loading";
  private worker!: Worker;
  private header!: Int32Array<SharedArrayBuffer>;
  private input!: Uint16Array<SharedArrayBuffer>;
  private columns = 80;
  private rows = 25;
  private lastCheck = 0;
  private canAnswer = false;
  private lastQuestion = 0;
  private readonly questions = new Map<number, (result: unknown) => void>();

  constructor(private readonly callbacks: RunnerCallbacks) {}

  start(): void {
    this.setState("loading");
    // A discarded worker does not answer any more.
    this.canAnswer = false;
    this.questions.forEach((resolve) => resolve(null));
    this.questions.clear();
    const shared = new SharedArrayBuffer(
      HEADER_LENGTH * Int32Array.BYTES_PER_ELEMENT + INPUT_CAPACITY * Uint16Array.BYTES_PER_ELEMENT
    );
    this.header = new Int32Array(shared, 0, HEADER_LENGTH);
    this.input = new Uint16Array(shared, this.header.byteLength);
    this.resize(this.columns, this.rows);

    const worker = new Worker(WORKER_URL, { type: "module" });
    this.worker = worker;
    worker.addEventListener("message", (event: MessageEvent<WorkerMessage>) => {
      // Messages of a discarded worker can still be on their way.
      if (worker === this.worker) this.handle(event.data, shared);
    });
    worker.addEventListener("error", (event) => {
      if (worker === this.worker) this.crash(undefined, event.message || "The C# worker could not be loaded.");
    });
  }

  run(files: SourceFile[]): void {
    if (this.state !== "ready") return;
    // Keys pressed after the previous program ended are not meant for this one.
    Atomics.store(this.header, INPUT_HEAD, Atomics.load(this.header, INPUT_TAIL));
    this.setState("running");
    this.post("run", files);
  }

  stop(): void {
    if (this.state !== "running") return;
    this.worker.terminate();
    this.start();
  }

  /** Compiles without running. Only the result of the latest check is reported. */
  check(files: SourceFile[]): void {
    if (this.state !== "ready") return;
    this.post("check", files, ++this.lastCheck);
  }

  /**
   * Calls an IntelliSense method of Runner/Program.cs. The result is null if there
   * is none, if IntelliSense is still loading or if a program is running.
   */
  ask<T>(method: string, ...args: unknown[]): Promise<T | null> {
    if (this.state !== "ready" || !this.canAnswer) return Promise.resolve(null);
    const id = ++this.lastQuestion;
    this.worker.postMessage({ type: "ask", id, method, args });
    return new Promise((resolve) => this.questions.set(id, resolve as (result: unknown) => void));
  }

  /** Passes keyboard input, encoded like in a terminal, to the running program. */
  sendInput(text: string): void {
    if (this.state !== "running") return;
    const tail = Atomics.load(this.header, INPUT_TAIL);
    let head = Atomics.load(this.header, INPUT_HEAD);
    const free = (tail - head - 1 + INPUT_CAPACITY) % INPUT_CAPACITY;
    if (text.length > free) return;

    for (let i = 0; i < text.length; i++) {
      this.input[head] = text.charCodeAt(i);
      head = (head + 1) % INPUT_CAPACITY;
    }
    // Publishing the new head last makes an escape sequence arrive in one piece.
    Atomics.store(this.header, INPUT_HEAD, head);
    Atomics.notify(this.header, INPUT_HEAD);
  }

  resize(columns: number, rows: number): void {
    this.columns = columns;
    this.rows = rows;
    Atomics.store(this.header, COLUMNS, columns);
    Atomics.store(this.header, ROWS, rows);
  }

  private post(type: "run" | "check", files: SourceFile[], id?: number): void {
    this.worker.postMessage({
      type,
      id,
      fileNames: files.map((file) => file.name),
      contents: files.map((file) => file.content),
    });
  }

  private setState(state: RunnerState): void {
    this.state = state;
    this.callbacks.onStateChange(state);
  }

  private handle(message: WorkerMessage, shared: SharedArrayBuffer): void {
    switch (message.type) {
      case "progress":
        this.callbacks.onProgress(message.loaded, message.total);
        break;
      case "ready":
        this.worker.postMessage({ type: "init", shared });
        this.setState("ready");
        break;
      case "output": {
        const header = this.header;
        this.callbacks.onOutput(message.text, () => {
          Atomics.add(header, OUTPUT_DONE, 1);
          Atomics.notify(header, OUTPUT_DONE);
        });
        break;
      }
      case "checked":
        // A run that started in the meantime reports its own diagnostics.
        if (message.id === this.lastCheck && this.state === "ready") this.callbacks.onChecked(message.diagnostics);
        break;
      case "compiled":
        this.callbacks.onChecked(message.diagnostics);
        break;
      case "finished":
        this.setState("ready");
        this.callbacks.onFinished(message);
        break;
      case "intelliSenseReady":
        this.canAnswer = true;
        break;
      case "answer":
        this.questions.get(message.id)?.(message.result);
        this.questions.delete(message.id);
        break;
      case "crashed":
        this.crash(message.exitCode, message.message);
        break;
    }
  }

  private crash(exitCode: number | undefined, message: string): void {
    const wasLoading = this.state === "loading";
    this.worker.terminate();
    if (wasLoading) {
      // Starting over would most likely fail again, so do not loop.
      this.setState("failed");
      this.callbacks.onLoadError(message);
      return;
    }

    if (this.state === "running") this.callbacks.onCrashed(exitCode, message);
    this.start();
  }
}
