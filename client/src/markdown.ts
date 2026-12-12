import purify from "dompurify";
import { marked } from "marked";
import type * as monaco from "monaco-editor";

const LANGUAGE_ALIASES: Record<string, string> = {
  ts: "typescript",
  js: "javascript",
  cs: "csharp",
  "c#": "csharp",
  html: "html",
  css: "css",
  json: "json",
  sh: "shell",
  bash: "shell",
  txt: "plaintext",
  text: "plaintext",
};

/**
 * Renders markdown to sanitized HTML. External images are routed through the
 * server-side image proxy so that assets of private exercise repositories load
 * and the student's browser does not talk to external hosts directly.
 */
function renderMarkdownToHtml(markdown: string): string {
  const html = purify.sanitize(marked.parse(markdown) as string);

  return html.replace(
    /<img\s+[^>]*src="(https:\/\/[^"]*)"[^>]*>/g,
    (match, originalUrl) => {
      return match.replace(
        originalUrl,
        `/github/exercise/image-proxy?imageUrl=${encodeURIComponent(originalUrl)}`
      );
    }
  );
}

// Highlighting replaces the line breaks with <br>, so the original code is kept here.
const codeSources = new WeakMap<Element, { text: string; language: string }>();

/**
 * Renders markdown into the container. The HTML is there right away, the
 * promise settles once the code blocks are highlighted, too.
 */
export async function renderMarkdown(
  container: HTMLElement,
  markdown: string,
  monacoApi: typeof monaco,
): Promise<void> {
  container.classList.add("markdown");
  container.innerHTML = renderMarkdownToHtml(markdown);
  const codeBlocks = [...container.querySelectorAll("pre > code")];
  codeBlocks.forEach(mountCodeBlock);
  await Promise.all(codeBlocks.map((codeElement) => highlight(codeElement, monacoApi)));
}

/**
 * Highlights all code blocks again. Necessary after a change of the theme, as
 * the numbers in Monaco's .mtk* classes mean different colors in every theme.
 */
export async function refreshCodeBlocks(monacoApi: typeof monaco): Promise<void> {
  const codeBlocks = [...document.querySelectorAll(".code-block code")];
  await Promise.all(codeBlocks.map((codeElement) => highlight(codeElement, monacoApi)));
}

async function highlight(codeElement: Element, monacoApi: typeof monaco): Promise<void> {
  const { text, language } = codeSources.get(codeElement)!;
  try {
    const highlighted = await monacoApi.editor.colorize(text, language, {});
    codeElement.innerHTML = purify.sanitize(highlighted);
  } catch {
    codeElement.textContent = text;
  }
}

/** Puts a header with the language and a copy button on top of the code. */
function mountCodeBlock(codeElement: Element) {
  // Without the line break that ends every fenced block, it would show as an empty line.
  const text = (codeElement.textContent ?? "").replace(/\n$/, "");
  const languageClass = [...codeElement.classList].find((name) => name.startsWith("language-"));
  const requestedLanguage = languageClass?.slice("language-".length) ?? "";
  const language = requestedLanguage.toLowerCase() || "plaintext";
  codeSources.set(codeElement, { text, language: LANGUAGE_ALIASES[language] ?? language });

  // The header lives next to the <pre>, not inside it. Inside, it would
  // scroll away with long lines and end up in the text selection.
  const pre = codeElement.parentElement!;
  const block = document.createElement("div");
  block.className = "code-block";
  pre.replaceWith(block);

  const header = document.createElement("div");
  header.className = "code-block-header";
  const label = document.createElement("span");
  label.textContent = requestedLanguage;
  const copy = document.createElement("button");
  copy.type = "button";
  copy.className = "code-block-copy";
  copy.textContent = "Copy";
  copy.addEventListener("click", async () => {
    copy.textContent = (await copyToClipboard(text)) ? "Copied" : "Copy failed";
    window.setTimeout(() => { copy.textContent = "Copy"; }, 1200);
  });
  header.append(label, copy);
  block.append(header, pre);
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    // navigator.clipboard is only available in secure contexts (https or
    // localhost). Plain http (e.g. LAN testing) needs the legacy fallback.
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }

    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    try {
      textarea.select();
      return document.execCommand("copy");
    } finally {
      textarea.remove();
    }
  } catch {
    return false;
  }
}
