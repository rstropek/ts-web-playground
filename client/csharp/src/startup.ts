import { ring } from "ldrs";
import { adoptApiKeyFromUrl } from "../../src/agent/key-storage";
import { STORAGE_NAMESPACE } from "./storage";

// Like ../../src/startup.ts, but it also waits for the .NET runtime.

const startup = document.getElementById("startup")!;
const app = document.getElementById("app-container")!;

async function startPlayground() {
  try {
    adoptApiKeyFromUrl(STORAGE_NAMESPACE);
    ring.register();
    const { playgroundReady } = await import("./main");
    await playgroundReady;
    app.style.removeProperty("visibility");
    app.inert = false;
    startup.remove();
  } catch (error) {
    console.error("Could not start the playground", error);
    startup.querySelector("l-ring")!.remove();
    document.getElementById("startup-progress")!.remove();
    document.getElementById("startup-status")!.textContent = "Could not load the playground.";
    const retry = document.getElementById("startup-retry")!;
    retry.hidden = false;
    retry.addEventListener("click", () => window.location.reload());
  }
}

void startPlayground();
