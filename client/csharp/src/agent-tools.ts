import type * as monaco from "monaco-editor";
import { summarizeToolCall } from "../../src/agent/rendering";
import { AGENT_TOOL_DEFINITIONS, createAgentTools, type AgentToolSet } from "../../src/agent/tools";
import type { Files } from "../../src/files";
import type { Diagnostic } from "./runner";

export type ConsoleOutput = {
  status: "not started" | "running" | "ended";
  code_changed_since_run: boolean;
  output: string;
};

/** What the agent can find out about the student's program. */
export type ProgramInfo = {
  getDiagnostics(): Diagnostic[];
  getConsoleOutput(): Promise<ConsoleOutput>;
};

const noParameters = { type: "object", properties: {}, additionalProperties: false };

/** The tools of the TypeScript playground, but with C# errors and the console. */
export function createCSharpAgentTools(
  files: Files,
  monacoApi: typeof monaco,
  exerciseSpecMarkdown: string,
  program: ProgramInfo
): AgentToolSet {
  const shared = createAgentTools(files, monacoApi, exerciseSpecMarkdown);
  return {
    definitions: [
      ...AGENT_TOOL_DEFINITIONS.filter(({ name }) => name !== "get_typescript_errors"),
      {
        name: "get_csharp_errors",
        description: "Get the current C# compiler errors and warnings. While a program is running, they belong to the code it was started with.",
        parameters: noParameters,
      },
      {
        name: "get_console_output",
        description: "Get the text that the console shows for the student's last run: program output, keyboard input, compiler errors, exceptions and how the program ended. Limited to the last 200 lines. A running program may be waiting for input. Programs that redraw the screen only leave their latest picture.",
        parameters: noParameters,
      },
    ],
    async execute(name, args) {
      switch (name) {
        case "get_csharp_errors":
          return JSON.stringify(program.getDiagnostics(), null, 2);
        case "get_console_output":
          return JSON.stringify(await program.getConsoleOutput(), null, 2);
        default:
          return shared.execute(name, args);
      }
    },
  };
}

export function summarizeCSharpToolCall(name: string, args: unknown): string {
  if (name === "get_csharp_errors") return "Check C# errors";
  if (name === "get_console_output") return "Read console";
  return summarizeToolCall(name, args);
}
