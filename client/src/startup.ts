import { ring } from "ldrs";
import { adoptApiKeyFromUrl } from "./agent/key-storage";

const startup = document.getElementById("startup")!;
const app = document.getElementById("app-container")!;
const startupConsole = window.console;

async function startPlayground() {
  try {
    adoptApiKeyFromUrl();
    ring.register();
    const { playgroundReady } = await import("./main");
    await playgroundReady;
    app.style.removeProperty("visibility");
    app.inert = false;
    startup.remove();
  } catch (error) {
    startupConsole.error("Could not start the playground", error);
    startup.querySelector("l-ring")!.remove();
    document.getElementById("startup-status")!.textContent = "Could not load the playground.";
    const retry = document.getElementById("startup-retry")!;
    retry.hidden = false;
    retry.addEventListener("click", () => window.location.reload());
  }
}

void startPlayground();
