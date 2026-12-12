# C# Playground (experiment)

A standalone page for C# console exercises. Students edit C# in Monaco; the code is compiled and executed in their browser only. Nothing links to it from the menu, and it is built separately from the TypeScript playground.

| Address | |
| --- | --- |
| `/playground/csharp/` | Asks for the URL of an exercise |
| `/playground/csharp/?exerciseUrl=…` | Opens an exercise |

## Exercises

Same YAML format as the TypeScript exercises, with `.cs` files. They are in [exercises_cs](../../exercises_cs) in the root of the repository and opened with their raw GitHub URL. The development server also serves them at `/playground/exercises_cs/`, e.g. `/playground/csharp/?exerciseUrl=/playground/exercises_cs/0050-Loops/christmas-tree.yaml`. Only the empty playground is part of this page.

- All `.cs` files are compiled together, with the settings of a new .NET 10 console project (top-level statements, implicit usings, nullable).
- `Program.cs` is opened first. A `sampleSolution` that is a single URL replaces `Program.cs`. URLs can be relative to the exercise, e.g. `christmas-tree.cs`.
- Other files are written to the working directory of the program, e.g. for `File.ReadAllLines("grades.csv")`.

## How it works

```text
startup.ts ── main.ts ── runner.ts ── web worker: worker.js ── Runner (.NET on WebAssembly): Roslyn, student program
                                                                      └── PlaygroundConsole: replaces System.Console
```

- **Stop** discards the worker and starts a new one, which also ends endless loops.
- The worker is blocked while a program runs. Keyboard input therefore goes through shared memory. Browsers only allow that on cross-origin isolated pages, hence the COOP/COEP headers in `nginx.conf` and `vite.config.ts`. It needs https or localhost.
- The COEP header also blocks images from most other sites. Exercise images are not affected, as they go through the image proxy of the Express server (`markdown.ts`). Without that server, e.g. with only `npm run dev:csharp`, they are missing.
- IntelliSense (`intellisense.ts`, `runner/Runner/IntelliSense.cs`) uses the engine of Visual Studio, which is part of Roslyn. Only the parameter hints are our own, because Roslyn keeps that part internal. It loads in the background once programs can run, and it pauses while a program runs.
- The descriptions of the .NET libraries are Microsoft's XML files from the SDK. `runner/Documentation` lists the included libraries; add a name there for more.
- .NET does not support console input and colors in browsers. `runner/Console` is a `System.Console` with the same members on top of terminal escape sequences.

Limitations: no threads (`new Thread`), no blocking on unfinished asynchronous work (`Task.Delay(100).Wait()`; `await` works), no coding agent, no saving to GitHub. The first visit downloads about 20 MB, 6 MB of them for IntelliSense after programs can already run. Browsers keep the files until we update them.

## Development

Requires the .NET 10 SDK in addition to Node.js. In `client/`:

```bash
npm ci
npm run build:csharp-runner   # after every change in csharp/runner
npm run dev:csharp            # http://localhost:5174/playground/csharp/
npx playwright install chromium   # once, for the tests
npm run test:csharp           # loading, input, stopping and errors in a real browser
```

To use it behind the Express server, start the server with `PROXY_TARGET=http://localhost:5174`.

## Removing it

1. Delete `client/csharp/` and `exercises_cs/`.
2. `client/package.json`: remove the `*:csharp*` scripts and the `@xterm/*` and `@playwright/test` packages, then run `npm install`.
3. `client/Dockerfile`: remove the `csharp-runner` stage, the `COPY --from=csharp-runner` line and `&& npm run build:csharp`.
4. `client/nginx.conf`: remove the `map` block and the two `/playground/csharp` locations.
5. `client/.dockerignore` and the root `README.md`: remove the lines that mention `csharp` or `exercises_cs`.

The small changes in `client/src` (`user.ts`, optional parameters in `exercise.ts` and `local-saves.ts`, `.cs` in `files.ts`, the null check in `theme.ts`) do no harm and can stay.
