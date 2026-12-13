import type { Files } from "./files";

/** Saves the editable files in the student's GitHub repository. */
export async function saveToCloud(files: Files, title: string, url = "/github/exercise/save"): Promise<boolean> {
  for (const file of files.getEditableFiles()) {
    const result = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title,
        fileName: file.fileName,
        content: file.model.getValue(),
      }),
    });
    if (!result.ok) {
      return false;
    }
  }
  return true;
}
