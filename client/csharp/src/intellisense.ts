import * as monaco from "monaco-editor";
// @ts-expect-error Not part of the public API, so there are no types.
import { StandaloneServices } from "monaco-editor/editor/standalone/browser/standaloneServices";
// @ts-expect-error
import { IStorageService } from "monaco-editor/platform/storage/common/storage";
import type { Files } from "../../src/files";
import type { CSharpRunner, SourceFile } from "./runner";

// The types match the records in ../runner/Runner/IntelliSense.cs.
type Completion = {
  label: string;
  suffix: string;
  note: string;
  kind: string;
  sort: string;
  filter: string;
  insert: string | null;
  using: boolean;
  preselect: boolean;
};
type Completions = { start: number; items: Completion[] };
type CompletionEdit = { edits: { start: number; end: number; text: string }[]; caret: number | null };
type Description = { signature: string; text: string };
type Signatures = {
  items: { label: string; text: string; parameters: { label: string; text: string }[] }[];
  activeSignature: number;
  activeParameter: number;
};

type CompletionItem = monaco.languages.CompletionItem & {
  index: number;
  using: boolean;
  model: monaco.editor.ITextModel;
};

/** The editor hands it back with the signature the student sees now. */
type SignatureHelp = monaco.languages.SignatureHelp & { suggested: number };

const { CompletionItemKind } = monaco.languages;
const KINDS: Record<string, monaco.languages.CompletionItemKind> = {
  Class: CompletionItemKind.Class,
  Constant: CompletionItemKind.Constant,
  Delegate: CompletionItemKind.Function,
  Enum: CompletionItemKind.Enum,
  EnumMember: CompletionItemKind.EnumMember,
  Event: CompletionItemKind.Event,
  ExtensionMethod: CompletionItemKind.Method,
  Field: CompletionItemKind.Field,
  Interface: CompletionItemKind.Interface,
  Keyword: CompletionItemKind.Keyword,
  Local: CompletionItemKind.Variable,
  Method: CompletionItemKind.Method,
  Namespace: CompletionItemKind.Module,
  Parameter: CompletionItemKind.Variable,
  Property: CompletionItemKind.Property,
  RangeVariable: CompletionItemKind.Variable,
  Snippet: CompletionItemKind.Snippet,
  Structure: CompletionItemKind.Struct,
  TypeParameter: CompletionItemKind.TypeParameter,
};

const APPLY_COMPLETION = "csharp.applyCompletion";

/** Suggestions, parameter hints and descriptions for the C# files. */
export function mountIntelliSense(files: Files, runner: CSharpRunner, currentFiles: () => SourceFile[]): void {
  // Show the descriptions next to the suggestions right away. Usually, they only
  // appear after Ctrl+Space, and no student would find that out.
  StandaloneServices.get(IStorageService).store("expandSuggestionDocs", true, 0, 0);

  // One question at a time. By the time it is its turn, a question can be
  // outdated because the student has typed on.
  let previous: Promise<unknown> = Promise.resolve();
  function ask<T>(token: monaco.CancellationToken, method: string, ...args: unknown[]): Promise<T | null> {
    const answer = previous.then(() => (token.isCancellationRequested ? null : runner.ask<T>(method, ...args)));
    previous = answer;
    return answer;
  }

  function askAt<T>(
    token: monaco.CancellationToken,
    method: string,
    model: monaco.editor.ITextModel,
    position: monaco.Position,
    ...args: unknown[]
  ): Promise<T | null> {
    const name = files.getFileNames().find((fileName) => files.getFile(fileName)!.model === model);
    if (!name) return Promise.resolve(null);
    const sources = currentFiles();
    return ask(
      token, method,
      sources.map((file) => file.name), sources.map((file) => file.content),
      name, model.getOffsetAt(position), ...args
    );
  }

  function toEdits(model: monaco.editor.ITextModel, change: CompletionEdit) {
    return change.edits.map(({ start, end, text }) => ({
      range: monaco.Range.fromPositions(model.getPositionAt(start), model.getPositionAt(end)),
      text,
    }));
  }

  monaco.languages.registerCompletionItemProvider("csharp", {
    triggerCharacters: [".", " "],

    async provideCompletionItems(model, position, context, token) {
      const offset = model.getOffsetAt(position);
      const line = model.getLineContent(position.lineNumber);
      const completions = await askAt<Completions>(
        token, "Complete", model, position, context.triggerCharacter === " "
      );
      if (!completions) return undefined;

      // The student may have typed on, but that does not move the start of the word.
      const range = monaco.Range.fromPositions(position.delta(0, completions.start - offset), position);
      const typed = line.slice(range.startColumn - 1, range.endColumn - 1);
      return {
        suggestions: completions.items.map((item, index): CompletionItem => ({
          index,
          using: item.using,
          model,
          label: { label: item.label, detail: item.suffix, description: item.note },
          kind: KINDS[item.kind] ?? CompletionItemKind.Text,
          sortText: item.sort,
          filterText: item.filter,
          preselect: item.preselect,
          range,
          // Snippets and the like change more than the current word. They restore
          // the text Roslyn knows first, and then apply its changes to it.
          insertText: item.insert ?? typed,
          command: item.insert === null
            ? { id: APPLY_COMPLETION, title: "", arguments: [model, index] }
            : undefined,
        })),
      };
    },

    async resolveCompletionItem(item, token) {
      const { index, using, model } = item as CompletionItem;
      const description = await ask<Description>(token, "DescribeCompletion", index);
      if (description) {
        item.detail = description.signature;
        item.documentation = description.text;
      }
      if (using) {
        const change = await ask<CompletionEdit>(token, "GetCompletionChange", index);
        // The last edit inserts the type itself, which the editor does anyway.
        if (change) item.additionalTextEdits = toEdits(model, change).slice(0, -1);
      }
      return item;
    },
  });

  monaco.editor.registerCommand(APPLY_COMPLETION, async (_accessor, model: monaco.editor.ITextModel, index: number) => {
    const version = model.getVersionId();
    const change = await runner.ask<CompletionEdit>("GetCompletionChange", index);
    const editor = monaco.editor.getEditors().find((candidate) => candidate.getModel() === model);
    if (!change || !editor || model.getVersionId() !== version) return;

    editor.executeEdits(APPLY_COMPLETION, toEdits(model, change));
    if (change.caret !== null) editor.setPosition(model.getPositionAt(change.caret));
    editor.pushUndoStop();
  });

  monaco.languages.registerSignatureHelpProvider("csharp", {
    signatureHelpTriggerCharacters: ["(", ","],
    signatureHelpRetriggerCharacters: [")"],

    async provideSignatureHelp(model, position, token, context) {
      const signatures = await askAt<Signatures>(token, "GetSignatures", model, position);
      if (!signatures) return undefined;

      const { items, activeParameter } = signatures;
      let { activeSignature } = signatures;
      let suggested = activeSignature;
      // Students can look through the overloads with the arrow keys. Their choice
      // must survive while they type the arguments.
      const shown = context.activeSignatureHelp as SignatureHelp | undefined;
      const isSameCall = shown?.signatures.length === items.length && shown.signatures[0].label === items[0].label;
      if (isSameCall && shown.activeSignature !== shown.suggested) {
        activeSignature = shown.activeSignature;
        suggested = -1;
      }

      const value: SignatureHelp = {
        suggested,
        signatures: items.map(({ label, text, parameters }) => ({
          label,
          documentation: text,
          parameters: parameters.map((parameter) => ({ label: parameter.label, documentation: parameter.text })),
        })),
        activeSignature,
        // A params parameter takes all remaining arguments.
        activeParameter: Math.min(activeParameter, Math.max(0, items[activeSignature].parameters.length - 1)),
      };
      return { value, dispose() {} };
    },
  });

  monaco.languages.registerHoverProvider("csharp", {
    async provideHover(model, position, token) {
      const description = await askAt<Description>(token, "Hover", model, position);
      if (!description) return undefined;
      return {
        contents: [
          { value: `\`\`\`csharp\n${description.signature}\n\`\`\`` },
          { value: escapeMarkdown(description.text) },
        ],
      };
    },
  });
}

function escapeMarkdown(text: string): string {
  return text.replace(/[\\`*_{}[\]()#+\-.!<>|~]/g, "\\$&");
}
