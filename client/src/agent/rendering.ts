export function summarizeToolCall(name: string, args: unknown): string {
  if (name === "list_files") return "List files";
  if (name === "get_typescript_errors") return "Check TypeScript errors";
  if (name === "get_exercise_spec") return "Read exercise spec";
  if (name === "read_file" && isRecord(args)) {
    const path = typeof args.path === "string" ? args.path : "file";
    const start = typeof args.start_line === "number" ? args.start_line : "?";
    const end = typeof args.end_line === "number" ? args.end_line : "?";
    return `Read ${path} · lines ${start}–${end}`;
  }
  return `Use ${name}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
