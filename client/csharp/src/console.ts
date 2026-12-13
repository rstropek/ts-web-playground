import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { getEditorFontSize, onEditorFontSizeChange } from "../../src/settings";

export type ConsoleCallbacks = {
  onInput(data: string): void;
  onInterrupt(): void;
  onResize(columns: number, rows: number): void;
};

/** More would only cost the agent time and money. */
const MAX_TEXT_LINES = 200;

/** The terminal next to the editor. */
export function mountConsole(container: HTMLElement, callbacks: ConsoleCallbacks) {
  const terminal = new Terminal({
    // Programs write \n, a terminal only starts at the left again after \r\n.
    convertEol: true,
    cursorBlink: true,
    fontFamily: "Consolas, 'Cascadia Mono', 'DejaVu Sans Mono', Menlo, 'Courier New', monospace",
    fontSize: getEditorFontSize(),
    // Keeps e.g. yellow text readable on the light editor themes.
    minimumContrastRatio: 4.5,
    scrollback: 5000,
  });
  const fit = new FitAddon();
  terminal.loadAddon(fit);
  terminal.open(container);

  terminal.onResize(({ cols, rows }) => callbacks.onResize(cols, rows));
  // Hidden while the specification is shown, there is nothing to measure then.
  const refit = () => {
    if (container.offsetParent !== null) fit.fit();
  };
  new ResizeObserver(refit).observe(container);
  onEditorFontSizeChange((fontSize) => {
    terminal.options.fontSize = fontSize;
    refit();
  });

  // Follow the editor theme, which theme.ts publishes as custom properties.
  const applyTheme = () => {
    const style = getComputedStyle(document.documentElement);
    const color = (name: string) => style.getPropertyValue(name).trim();
    terminal.options.theme = {
      background: color("--editor-bg-color"),
      foreground: color("--editor-fg-color"),
      cursor: color("--editor-fg-color"),
      cursorAccent: color("--editor-bg-color"),
      selectionBackground: color("--editor-selection-bg-color"),
    };
  };
  applyTheme();
  new MutationObserver(applyTheme).observe(document.documentElement, { attributeFilter: ["style"] });

  terminal.attachCustomKeyEventHandler((event) => {
    const control = event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey;
    // Like in other terminals, Ctrl+C copies if text is selected.
    const key = event.key.toLowerCase();
    if (control && key === "c") {
      if (event.type === "keydown" && !terminal.hasSelection()) callbacks.onInterrupt();
      return false;
    }
    // Let the browser paste instead of sending the control character.
    return !(control && key === "v");
  });
  terminal.onData(callbacks.onInput);

  return {
    write: (text: string, done?: () => void) => terminal.write(text, done),
    /** Messages of the playground itself, dimmed to tell them from program output. */
    note: (text: string) => terminal.write(`\x1b[0m\x1b[?25h\x1b[2m${text}\x1b[0m\n`),
    error: (text: string) => terminal.write(`\x1b[0m\x1b[?25h\x1b[31m${text}\x1b[0m\n`),
    /** Starts a new line unless the cursor is already at the beginning of one. */
    endLine: (then: () => void) =>
      terminal.write("", () => {
        if (terminal.buffer.active.cursorX > 0) terminal.write("\n");
        then();
      }),
    reset: () => terminal.reset(),
    /** What the terminal shows, including the last lines that scrolled out of view. */
    async getText(): Promise<string> {
      // Text is displayed with a delay, wait for what is still on its way.
      await new Promise<void>((resolve) => terminal.write("", resolve));
      const buffer = terminal.buffer.active;
      let end = buffer.length;
      while (end > 0 && !buffer.getLine(end - 1)!.translateToString(true)) end--;

      let text = "";
      for (let i = Math.max(0, end - MAX_TEXT_LINES); i < end; i++) {
        const isContinued = i + 1 < end && buffer.getLine(i + 1)!.isWrapped;
        text += buffer.getLine(i)!.translateToString(!isContinued) + (isContinued ? "" : "\n");
      }
      return text;
    },
    focus: () => terminal.focus(),
  };
}
