import type { EditorFile } from "./files";

export function mountFileSelector(
  root: HTMLElement,
  files: EditorFile[],
  initialFile: EditorFile | undefined,
  onSelect: (file: EditorFile) => void,
): () => EditorFile | undefined {
  const trigger = root.querySelector<HTMLButtonElement>("#file-trigger")!;
  const name = trigger.querySelector(".file-name")!;
  const list = root.querySelector<HTMLElement>("#file-options")!;
  const lockTemplate = root.querySelector<HTMLTemplateElement>("#file-lock")!;
  const selectedLock = lockTemplate.content.firstElementChild!.cloneNode(true) as SVGElement;
  trigger.prepend(selectedLock);
  let selectedIndex = initialFile ? files.indexOf(initialFile) : -1;
  let activeIndex = selectedIndex;
  let search = "";
  let lastSearch = 0;

  function fileLabel(file: EditorFile) {
    return file.isEditable ? file.fileName : `${file.fileName} (read-only)`;
  }

  const options = files.map((file, index) => {
    const option = document.createElement("div");
    option.id = `file-option-${index}`;
    option.setAttribute("role", "option");
    option.setAttribute("aria-label", fileLabel(file));
    option.title = fileLabel(file);

    if (!file.isEditable) option.append(lockTemplate.content.cloneNode(true));
    const name = document.createElement("span");
    name.className = "file-name";
    name.textContent = file.fileName;
    option.append(name);
    option.addEventListener("click", () => selectFile(index));
    return option;
  });
  list.replaceChildren(...options);

  function updateSelection() {
    const file = files[selectedIndex];
    name.textContent = file?.fileName ?? "No files";
    selectedLock.toggleAttribute("hidden", !file || file.isEditable);
    trigger.setAttribute("aria-label", file ? `File: ${fileLabel(file)}` : "No files");
    trigger.title = file ? fileLabel(file) : "";
    options.forEach((option, index) => option.setAttribute("aria-selected", String(index === selectedIndex)));
  }

  function highlight(index: number) {
    options[activeIndex]?.removeAttribute("data-active");
    activeIndex = Math.max(0, Math.min(index, options.length - 1));
    const option = options[activeIndex];
    option.setAttribute("data-active", "");
    trigger.setAttribute("aria-activedescendant", option.id);
    option.scrollIntoView({ block: "nearest" });
  }

  function open() {
    list.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    highlight(selectedIndex);
    trigger.focus();
  }

  function close() {
    list.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    trigger.removeAttribute("aria-activedescendant");
    search = "";
  }

  function selectFile(index: number) {
    if (selectedIndex !== index) {
      selectedIndex = index;
      updateSelection();
      onSelect(files[index]);
    }
    close();
    trigger.focus();
  }

  updateSelection();
  trigger.disabled = !files.length;
  trigger.addEventListener("click", () => {
    if (list.hidden) open();
    else close();
  });

  trigger.addEventListener("keydown", (event) => {
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp":
        event.preventDefault();
        if (list.hidden) open();
        else highlight(activeIndex + (event.key === "ArrowDown" ? 1 : -1));
        return;
      case "Home":
      case "End":
        event.preventDefault();
        if (list.hidden) open();
        highlight(event.key === "Home" ? 0 : options.length - 1);
        return;
      case "Enter":
      case " ":
        if (!list.hidden) {
          event.preventDefault();
          selectFile(activeIndex);
        }
        return;
      case "Escape":
        if (!list.hidden) {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
        return;
      case "Tab":
        close();
        return;
    }

    if (event.key.length !== 1 || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    if (list.hidden) open();
    const letter = event.key.toLocaleLowerCase();
    const now = performance.now();
    search = now - lastSearch > 500 || search === letter ? letter : search + letter;
    lastSearch = now;
    for (let offset = search.length === 1 ? 1 : 0; offset <= files.length; offset++) {
      const index = (activeIndex + offset) % files.length;
      if (files[index].fileName.toLocaleLowerCase().startsWith(search)) {
        highlight(index);
        break;
      }
    }
  });

  document.addEventListener("pointerdown", (event) => {
    if (!list.hidden && !root.contains(event.target as Node)) close();
  });
  document.addEventListener("focusin", (event) => {
    if (!list.hidden && !root.contains(event.target as Node)) close();
  });
  // Clicks inside the preview iframe don't bubble to the parent document.
  window.addEventListener("blur", close);

  return () => files[selectedIndex];
}
