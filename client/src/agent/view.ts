import type * as monaco from "monaco-editor";
import { renderMarkdown } from "../markdown";
import { summarizeToolCall } from "./rendering";
import { clearStoredApiKey, getStoredActivityTitle, getStoredApiKey, onStoredApiKeyRemoved, setStoredApiKey } from "./key-storage";
import { endAgentLogin, loadActivities, parseActivityCode, requestActivityKey, type ActivitiesResult } from "./activities";
import type { AgentToolSet } from "./tools";
import { AgentController, verifyApiKey } from "./transport";

const ACTIVITY_MESSAGES = {
  "not-found": "This activity does not exist or is not open right now. Check the code, or ask your teacher.",
  unavailable: "Could not load your Novedu activities right now.",
};

/** For another playground that uses the same agent view. */
export interface AgentViewOptions {
  url?: string;
  keyNamespace?: string;
  summarizeTool?: (name: string, args: unknown) => string;
}

export function mountAgentView(
  tools: AgentToolSet,
  monacoApi: typeof monaco,
  isAnonymous: boolean,
  { url, keyNamespace, summarizeTool = summarizeToolCall }: AgentViewOptions = {},
) {
  const section = document.getElementById("agent")! as HTMLElement;
  const start = document.getElementById("agent-start")! as HTMLDivElement;
  const startMessage = document.getElementById("agent-start-message")! as HTMLParagraphElement;
  const choose = document.getElementById("agent-choose")! as HTMLDivElement;
  const activityList = document.getElementById("agent-activity-list")! as HTMLDivElement;
  const activityButtons = document.getElementById("agent-activities")! as HTMLDivElement;
  const codeForm = document.getElementById("agent-code-form")! as HTMLFormElement;
  const codeInput = document.getElementById("agent-code")! as HTMLInputElement;
  const login = document.getElementById("agent-login")! as HTMLDivElement;
  const loginLink = document.getElementById("agent-login-link")! as HTMLAnchorElement;
  const noAccount = document.getElementById("agent-no-account")! as HTMLDivElement;
  const retryButton = document.getElementById("agent-retry")! as HTMLButtonElement;
  const useKeyButton = document.getElementById("agent-use-key")! as HTMLButtonElement;
  const keyForm = document.getElementById("agent-key-form")! as HTMLFormElement;
  const keyInput = document.getElementById("agent-api-key")! as HTMLInputElement;
  const loading = document.getElementById("agent-loading")! as HTMLDivElement;
  const loadingMessage = document.getElementById("agent-loading-message")! as HTMLParagraphElement;
  const conversation = document.getElementById("agent-conversation")! as HTMLDivElement;
  const activityTitleLabel = document.getElementById("agent-activity-title")! as HTMLDivElement;
  const chat = document.getElementById("agent-chat")! as HTMLDivElement;
  const messageForm = document.getElementById("agent-message-form")! as HTMLFormElement;
  const messageInput = document.getElementById("agent-message")! as HTMLTextAreaElement;
  const expandButton = document.getElementById("agent-expand")! as HTMLButtonElement;
  const sendButton = document.getElementById("agent-send")! as HTMLButtonElement;
  const stopButton = document.getElementById("agent-stop")! as HTMLButtonElement;
  const startOverButton = document.getElementById("agent-start-over")! as HTMLButtonElement;
  const changeActivityButton = document.getElementById("agent-change-activity")! as HTMLButtonElement;
  const logoutButton = document.getElementById("agent-logout")! as HTMLButtonElement;
  const textMessages = new Map<string, HTMLDivElement>();
  const toolEntries = new Map<string, HTMLDetailsElement>();
  let controller: AgentController | undefined;

  const scrollToBottom = () => {
    conversation.scrollTop = conversation.scrollHeight;
  };

  // Growing the input should keep the last reply in view unless the reader
  // has scrolled up to an earlier message.
  let previousHeight = 0;
  new ResizeObserver(() => {
    const height = conversation.clientHeight;
    if (!height) return;
    if (height < previousHeight && conversation.scrollHeight - conversation.scrollTop <= previousHeight + 1) {
      scrollToBottom();
    }
    previousHeight = height;
  }).observe(conversation);

  const setExpanded = (expanded: boolean) => {
    expandButton.ariaExpanded = String(expanded);
    expandButton.querySelector("span")!.textContent = expanded ? "Collapse" : "Expand";
  };

  const clearMessage = () => {
    messageInput.value = "";
    setExpanded(false);
  };

  expandButton.addEventListener("click", () => {
    setExpanded(expandButton.ariaExpanded !== "true");
    messageInput.focus();
  });

  // Only pull focus back into the chat if the student is still working there.
  // Otherwise a finished run would steal focus from the code editor.
  const focusMessageInput = () => {
    const active = document.activeElement;
    if (!active || active === document.body || section.contains(active)) {
      messageInput.focus();
    }
  };

  // The agent pane is hidden unless it is the active view, and the key check
  // resolves whenever it resolves - often while the student is typing code.
  // Focusing unconditionally would yank the caret out of the editor.
  const focusIfVisible = (element: HTMLElement) => {
    if (section.offsetParent !== null) element.focus();
  };

  // Bridges the gap between sending a turn and the first token of the answer,
  // so a slow model does not look like a crash.
  const waiting = document.createElement("div");
  waiting.className = "agent-status agent-status-muted agent-waiting";
  waiting.setAttribute("aria-live", "polite");
  waiting.textContent = "Waiting for the coding agent…";

  const showWaiting = () => {
    chat.appendChild(waiting);
    scrollToBottom();
  };
  const hideWaiting = () => waiting.remove();

  const setStartMessage = (text?: string, isError = false) => {
    startMessage.textContent = text ?? "";
    startMessage.hidden = !text;
    startMessage.classList.toggle("agent-start-message-error", isError);
  };

  const showLoading = (text: string) => {
    start.hidden = true;
    loadingMessage.textContent = text;
    loading.hidden = false;
  };

  const addStatus = (text: string, className = "") => {
    const status = document.createElement("div");
    status.className = `agent-status ${className}`.trim();
    status.textContent = text;
    chat.appendChild(status);
    scrollToBottom();
  };

  const startSession = (apiKey: string, activityTitle = "") => {
    controller = new AgentController({
      apiKey,
      tools,
      url,
      callbacks: {
        onUserMessage(content) {
          const message = document.createElement("div");
          message.className = "agent-message agent-message-user";
          message.textContent = content;
          chat.appendChild(message);
          scrollToBottom();
        },
        onRunningChanged(running) {
          if (running) showWaiting();
          else hideWaiting();
          messageInput.disabled = running;
          expandButton.disabled = running;
          sendButton.disabled = running;
          startOverButton.disabled = running;
          changeActivityButton.disabled = running;
          stopButton.hidden = !running;
          if (!running) focusMessageInput();
        },
        onTextStart(messageId) {
          hideWaiting();
          const message = document.createElement("div");
          message.className = "agent-message agent-message-assistant agent-message-streaming";
          message.setAttribute("aria-live", "polite");
          chat.appendChild(message);
          textMessages.set(messageId, message);
          scrollToBottom();
        },
        onTextDelta(messageId, delta) {
          const message = textMessages.get(messageId);
          if (message) message.textContent = `${message.textContent ?? ""}${delta}`;
          scrollToBottom();
        },
        onTextComplete(messageId, content) {
          const message = textMessages.get(messageId);
          if (!message) return;
          message.classList.remove("agent-message-streaming");
          void renderMarkdown(message, content, monacoApi).then(scrollToBottom);
        },
        onToolStart(toolCallId, name) {
          hideWaiting();
          const details = document.createElement("details");
          details.className = "agent-tool-call";
          const summary = document.createElement("summary");
          summary.textContent = summarizeTool(name, {});
          details.appendChild(summary);
          chat.appendChild(details);
          toolEntries.set(toolCallId, details);
          scrollToBottom();
        },
        onToolComplete(toolCallId, name, args, result) {
          const details = toolEntries.get(toolCallId);
          if (!details) return;
          details.querySelector("summary")!.textContent = summarizeTool(name, args);
          const argumentsTitle = document.createElement("strong");
          argumentsTitle.textContent = "Arguments";
          const argumentsText = document.createElement("pre");
          argumentsText.textContent = JSON.stringify(args, null, 2);
          const resultTitle = document.createElement("strong");
          resultTitle.textContent = "Result";
          const resultText = document.createElement("pre");
          resultText.textContent = result;
          details.append(argumentsTitle, argumentsText, resultTitle, resultText);
          // The tool result goes back to the model, so the wait starts over.
          if (controller?.isRunning) showWaiting();
          scrollToBottom();
        },
        onStopped(partialMessageIds) {
          hideWaiting();
          if (!controller) return; // Logged out while the agent was answering.
          for (const id of partialMessageIds) {
            const message = textMessages.get(id);
            if (!message) continue;
            message.classList.remove("agent-message-streaming");
            const stopped = document.createElement("div");
            stopped.className = "agent-stopped-label";
            stopped.textContent = "Stopped";
            message.appendChild(stopped);
          }
          if (!partialMessageIds.length) addStatus("Stopped", "agent-status-muted");
          scrollToBottom();
        },
        onError(message, code) {
          hideWaiting();
          addStatus(message, "agent-status-error");
          // A key that died mid-session would otherwise be restored on the next
          // page load and fail again. Only a flat rejection counts: a closed or
          // expired activity leaves the key itself perfectly good.
          if (code === "invalid_api_key") clearStoredApiKey(keyNamespace);
        },
      },
    });

    activityTitleLabel.textContent = activityTitle;
    activityTitleLabel.title = activityTitle;
    keyInput.value = "";
    codeInput.value = "";
    start.hidden = true;
    loading.hidden = true;
    conversation.hidden = false;
    messageForm.hidden = false;
    focusIfVisible(messageInput);
  };

  // What the student can do depends on how they are logged in. Wherever the key form
  // is not the main way in, it is one click away.
  const showStart = (result: ActivitiesResult, message?: string, isError = false) => {
    const { status } = result;
    const activities = status === "ready" ? result.activities : [];
    activityButtons.replaceChildren(...activities.map(({ code, title }) => {
      const button = document.createElement("button");
      button.type = "button";
      const name = document.createElement("span");
      name.textContent = title;
      const codeLabel = document.createElement("small");
      codeLabel.textContent = code;
      button.append(name, codeLabel);
      button.addEventListener("click", () => void chooseActivity(code));
      return button;
    }));
    activityList.hidden = !activities.length;
    choose.hidden = status !== "ready";
    login.hidden = status !== "login-needed";
    noAccount.hidden = status !== "no-novedu-account";
    retryButton.hidden = status !== "unavailable" && status !== "no-novedu-account";
    keyForm.hidden = status !== "login-needed" && status !== "key-only";
    useKeyButton.hidden = !keyForm.hidden;

    setStartMessage(message ?? (status === "unavailable" ? ACTIVITY_MESSAGES.unavailable : undefined), isError);
    loading.hidden = true;
    start.hidden = false;
    if (status === "ready" && !activities.length) focusIfVisible(codeInput);
    if (status === "key-only") focusIfVisible(keyInput);
  };

  const openStart = async (message?: string, isError = false) => {
    showLoading("Loading your activities…");
    showStart(await loadActivities(), message, isError);
  };

  const chooseActivity = async (code: string) => {
    showLoading("Starting the activity…");
    const result = await requestActivityKey(code);
    if (result.status === "ready") {
      setStoredApiKey(result.apiKey, result.title, keyNamespace);
      startSession(result.apiKey, result.title);
    } else if (result.status === "not-found" || result.status === "unavailable") {
      // Neither says anything about the list, so the student can simply try again.
      setStartMessage(ACTIVITY_MESSAGES[result.status], true);
      loading.hidden = true;
      start.hidden = false;
    } else {
      showStart(result);
    }
  };

  const leaveChat = () => {
    const leaving = controller;
    controller = undefined;
    leaving?.stop();
    chat.replaceChildren();
    textMessages.clear();
    toolEntries.clear();
    clearMessage();
    conversation.hidden = true;
    messageForm.hidden = true;
  };

  const showLoggedOut = () => openStart("You are logged out of the agent.");

  // Logs in only the agent, unless the playground itself uses the school login.
  loginLink.href = `/login?for=agent&returnTo=${encodeURIComponent(window.location.pathname + window.location.search)}`;
  // Whoever logs in starts fresh instead of getting the activity from before.
  loginLink.addEventListener("click", () => clearStoredApiKey(keyNamespace));
  retryButton.addEventListener("click", () => void openStart());
  useKeyButton.addEventListener("click", () => {
    keyForm.hidden = false;
    useKeyButton.hidden = true;
    keyInput.focus();
  });

  codeForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const code = parseActivityCode(codeInput.value);
    if (code) void chooseActivity(code);
    else setStartMessage("This is not an activity code. It looks like cs-arrays.", true);
  });

  keyForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const apiKey = keyInput.value.trim();
    if (!apiKey) return;

    showLoading("Checking your key…");
    const result = await verifyApiKey(apiKey);
    // Only a key that has just been proven to work is worth remembering.
    if (result.status === "valid") {
      setStoredApiKey(apiKey, undefined, keyNamespace);
      startSession(apiKey);
      return;
    }
    setStartMessage(result.message, result.status === "invalid");
    loading.hidden = true;
    start.hidden = false;
    focusIfVisible(keyInput);
  });

  messageForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const content = messageInput.value;
    if (!controller || !content.trim()) return;
    clearMessage();
    void controller.send(content);
  });

  messageInput.addEventListener("keydown", (event) => {
    // Enter also commits an IME composition (e.g. Japanese input). Sending
    // there would submit a half-composed message.
    if (event.isComposing) return;
    if (event.key === "Escape" && expandButton.ariaExpanded === "true") {
      event.preventDefault();
      setExpanded(false);
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      messageForm.requestSubmit();
    }
  });
  changeActivityButton.addEventListener("click", () => {
    if (controller?.isRunning) return;
    // The key stays until another one replaces it. Removing it here would log out
    // the agent in other tabs.
    leaveChat();
    void openStart();
  });
  logoutButton.addEventListener("click", async () => {
    leaveChat();
    showLoading("Logging out…");
    await endAgentLogin();
    clearStoredApiKey(keyNamespace); // Last, because other tabs react to it.
    await showLoggedOut();
  });
  onStoredApiKeyRemoved(() => {
    if (!controller) return;
    leaveChat();
    void showLoggedOut();
  }, keyNamespace);

  stopButton.addEventListener("click", () => controller?.stop());
  startOverButton.addEventListener("click", () => {
    if (!controller?.resetConversation()) return;
    chat.replaceChildren();
    textMessages.clear();
    toolEntries.clear();
    clearMessage();
    messageInput.focus();
  });

  // Most page loads never open the agent, so nothing is asked of Novedu until the
  // student does.
  const opened = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    opened.disconnect();
    void restoreStoredKey();
  });
  opened.observe(section);

  // Moving to the next exercise is a full page load, so without this the student
  // would choose the activity over and over. A remembered key is only trusted as far
  // as the check confirms it.
  async function restoreStoredKey() {
    // Only a school login gives a key with a title. If that login is over, for example
    // because the session expired, the agent must not stay logged in.
    if (isAnonymous && getStoredActivityTitle(keyNamespace)) {
      showLoading("Opening your activity…");
      const result = await loadActivities();
      if (result.status === "login-needed") {
        clearStoredApiKey(keyNamespace);
        return showStart(result);
      }
    }

    const apiKey = getStoredApiKey(keyNamespace);
    if (!apiKey) return openStart();

    showLoading("Opening your activity…");
    const result = await verifyApiKey(apiKey);
    if (result.status === "valid") return startSession(apiKey, getStoredActivityTitle(keyNamespace));
    // "closed" and "unknown" say nothing bad about the key itself, so it stays put
    // and will be picked up again on the next load.
    if (result.status === "invalid") clearStoredApiKey(keyNamespace);
    await openStart(
      result.status === "unknown" ? `${result.message} Reload the page later, or start again here.` : result.message,
      result.status === "invalid",
    );
  }
}
