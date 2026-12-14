import { expect, test, type Page } from "@playwright/test";

const runButton = (page: Page) => page.locator("#run");
const output = (page: Page) => page.locator(".xterm-rows");

/** Opens an exercise that consists of this program. */
async function open(page: Page, code: string) {
  // JSON is valid YAML.
  const exercise = { title: "Test", files: { "Program.cs": { content: code, isEditable: true } } };
  await page.route((url) => url.pathname === "/test.yaml", (route) => route.fulfill({ json: exercise }));
  await page.goto("/playground/csharp/?exerciseUrl=/test.yaml");
}

/** Starts the program. The console has the focus afterwards. */
async function run(page: Page) {
  await expect(runButton(page)).toHaveText("Run", { timeout: 30_000 });
  await runButton(page).click();
}

async function enter(page: Page, line: string) {
  await page.keyboard.type(line);
  await page.keyboard.press("Enter");
}

test("mobile Code view shows the editor without the right pane", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // The pane switcher only needs the runner's ready signal.
  await page.context().route("**/runner/worker.js", (route) => route.fulfill({
    contentType: "text/javascript",
    headers: { "Cross-Origin-Embedder-Policy": "require-corp" },
    body: 'postMessage({ type: "ready" });',
  }));
  await open(page, 'Console.WriteLine("Hello");');

  const editor = page.locator("#editor");
  const result = page.locator("#result-area");
  const views = page.getByRole("navigation", { name: "Playground views" });
  const codeButton = views.getByRole("button", { name: "Code", exact: true });
  await expect(codeButton).toHaveAttribute("aria-pressed", "true");
  await expect(editor).toBeVisible();
  await expect(result).toBeHidden();

  await views.getByRole("button", { name: "Console", exact: true }).click();
  await expect(result).toBeVisible();
  await expect(editor).toBeHidden();

  await codeButton.click();
  await expect(editor).toBeVisible();
  await expect(result).toBeHidden();
});

test.describe("loading", () => {
  test("the loading screen stays until programs can run", async ({ page }) => {
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    await page.route(/Microsoft\.CodeAnalysis\.CSharp\.\w+\.wasm$/, async (route) => {
      await released;
      await route.continue();
    });
    await open(page, `Console.WriteLine("Hello");`);
    await expect(page.getByText("Loading C#…")).toBeVisible();
    await expect(runButton(page)).toBeHidden();
    release();
    await expect(runButton(page)).toBeVisible({ timeout: 30_000 });
    await expect(runButton(page)).toHaveText("Run");
    await expect(page.locator("#startup")).toHaveCount(0);
  });

  test("offers to retry if C# cannot be loaded", async ({ page }) => {
    await page.route("**/runner/worker.js", (route) => route.abort());
    await open(page, `Console.WriteLine("Hello");`);
    await expect(page.getByText("Could not load the playground.")).toBeVisible();
    await page.unroute("**/runner/worker.js");
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(runButton(page)).toBeVisible({ timeout: 30_000 });
  });
});

test.describe("input", () => {
  test("ReadLine supports backspace", async ({ page }) => {
    await open(page, `Console.WriteLine($"Hello {Console.ReadLine()}!");`);
    await run(page);
    await page.keyboard.type("Jörgx");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Enter");
    await expect(output(page)).toContainText("Hello Jörg!");
  });

  test("keys typed for one program do not reach the next one", async ({ page }) => {
    await open(page, `Console.WriteLine($"[{Console.ReadLine()}]");`);
    await run(page);
    await enter(page, "first");
    await page.keyboard.type("too much");
    await expect(output(page)).toContainText("[first]");
    await run(page);
    await enter(page, "second");
    await expect(output(page)).toContainText("[second]");
  });

  test("ReadKey knows special keys", async ({ page }) => {
    await open(page, `while (true) Console.Write(Console.ReadKey(true).Key + " ");`);
    await run(page);
    for (const key of ["ArrowUp", "a", "F5", "Escape"]) await page.keyboard.press(key);
    await expect(output(page)).toContainText("UpArrow A F5 Escape");
  });

  test("KeyAvailable lets a game loop run until a key is pressed", async ({ page }) => {
    await open(page, `
      while (!Console.KeyAvailable) { Console.Write("."); Thread.Sleep(50); }
      Console.Write(Console.ReadKey(true).Key);`);
    await run(page);
    await expect(output(page)).toContainText("...");
    await page.keyboard.press("x");
    await expect(output(page)).toContainText(".X");
  });
});

test.describe("stopping", () => {
  test("Stop ends an endless loop, and the next program works", async ({ page }) => {
    await open(page, `
      var line = Console.ReadLine();
      Console.WriteLine($"got {line}");
      while (line == "loop") { }`);
    await run(page);
    await enter(page, "loop");
    await expect(output(page)).toContainText("got loop");
    await runButton(page).click();
    await expect(output(page)).toContainText("Program stopped.");
    await run(page);
    await enter(page, "again");
    await expect(output(page)).toContainText("got again");
  });

  test("Stop ends endless output", async ({ page }) => {
    await open(page, `while (true) Console.WriteLine("spam");`);
    await run(page);
    await expect(output(page)).toContainText("spam");
    await runButton(page).click();
    await expect(output(page)).toContainText("Program stopped.", { timeout: 2000 });
  });

  test("Ctrl+C ends a program that waits for input", async ({ page }) => {
    await open(page, `Console.Write("Name: "); Console.ReadLine();`);
    await run(page);
    await expect(output(page)).toContainText("Name:");
    await page.keyboard.press("Control+c");
    await expect(output(page)).toContainText("Program stopped.");
  });
});

test.describe("errors", () => {
  test("compiler errors show the position", async ({ page }) => {
    await open(page, `int number = "text";`);
    await run(page);
    await expect(output(page)).toContainText("Program.cs(1,14): error CS0029");
  });

  test("exceptions show the line", async ({ page }) => {
    await open(page, `Console.WriteLine("start");\nthrow new Exception("boom");`);
    await run(page);
    await expect(output(page)).toContainText("System.Exception: boom");
    await expect(output(page)).toContainText("Program.cs:line 2");
  });

  // These two take the .NET runtime down, so the page has to start a new one.
  for (const [name, statement, message] of [
    ["stack overflow", "F(0); int F(int n) => F(n + 1) + 1;", "The program was terminated"],
    ["Environment.Exit", "Environment.Exit(7);", "exit code 7"],
  ]) {
    test(`the next program works after ${name}`, async ({ page }) => {
      await open(page, `if (Console.ReadLine() == "crash") { ${statement} } Console.WriteLine("alive");`);
      await run(page);
      await enter(page, "crash");
      await expect(output(page)).toContainText(message);
      await run(page);
      await enter(page, "ok");
      await expect(output(page)).toContainText("alive");
    });
  }
});

test("the agent reads the console and the compiler errors", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("csharp_noveduApiKey", "nvk-test"));
  await page.route("**/api/novedu-agent/key-check", (route) => route.fulfill({ json: { status: "valid" } }));
  // The first answer of the simulated agent calls both tools, the second one is text.
  const requests: { messages: { role: string; content: string }[] }[] = [];
  await page.route("**/api/novedu-agent?playground=csharp", (route) => {
    const { threadId, runId, messages } = route.request().postDataJSON();
    requests.push({ messages });
    const answer = requests.length === 1
      ? ["get_console_output", "get_csharp_errors"].flatMap((toolCallName) => [
          { type: "TOOL_CALL_START", toolCallId: toolCallName, toolCallName },
          { type: "TOOL_CALL_ARGS", toolCallId: toolCallName, delta: "{}" },
          { type: "TOOL_CALL_END", toolCallId: toolCallName },
        ])
      : [
          { type: "TEXT_MESSAGE_START", messageId: "answer", role: "assistant" },
          { type: "TEXT_MESSAGE_CONTENT", messageId: "answer", delta: "I see." },
          { type: "TEXT_MESSAGE_END", messageId: "answer" },
        ];
    const events = [{ type: "RUN_STARTED", threadId, runId }, ...answer, { type: "RUN_FINISHED", threadId, runId }];
    return route.fulfill({
      contentType: "text/event-stream",
      body: events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""),
    });
  });

  await open(page, `int unused;\nConsole.Write("Name: ");\nConsole.WriteLine($"Hello {Console.ReadLine()}!");\nConsole.ReadLine();`);
  await run(page);
  await enter(page, "Anna");
  await expect(output(page)).toContainText("Hello Anna!");

  await page.locator("#agent-selector").click();
  await page.locator("#agent-message").fill("What does my program do?");
  await page.keyboard.press("Enter");
  await expect(page.locator("#agent-chat")).toContainText("Read console");
  await expect(page.locator("#agent-chat")).toContainText("I see.");

  const [consoleOutput, errors] = requests[1].messages
    .filter((message) => message.role === "tool")
    .map((message) => JSON.parse(message.content));
  expect(consoleOutput).toEqual({
    status: "running",
    code_changed_since_run: false,
    output: "Name: Anna\nHello Anna!\n",
  });
  expect(errors).toMatchObject([{ id: "CS0168", severity: "warning", startLine: 1 }]);
});
