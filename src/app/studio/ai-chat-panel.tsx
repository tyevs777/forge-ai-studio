"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  buildAppChangeDiff,
  parseAppChangeProposal,
  stripAppChangeProposalFence,
  type AppChangeDiffLine,
  type AppChangeProposal,
} from "./app-change-proposal";

export type ChatUsage = {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
};

export type ChatToolCall = {
  id: string;
  name: string;
  arguments: string;
};

export type ChatStreamEvent =
  | { type: "start"; provider: string; model: string }
  | { type: "context"; includedFiles: string[]; omittedFiles: string[]; truncated: boolean }
  | { type: "text_delta"; text: string }
  | { type: "tool_call"; id: string; name: string; arguments: string }
  | { type: "usage"; usage: ChatUsage }
  | { type: "done"; finishReason: string; durationMs: number }
  | { type: "error"; message: string };

type UserTurn = {
  id: string;
  role: "user";
  content: string;
};

export type AssistantTurn = {
  id: string;
  role: "assistant";
  content: string;
  proposal?: AppChangeProposal;
  proposalError?: string;
  provider?: string;
  model?: string;
  includedFiles?: string[];
  omittedFiles?: string[];
  truncated?: boolean;
  toolCalls: ChatToolCall[];
  usage?: ChatUsage;
  finishReason?: string;
  durationMs?: number;
  error?: string;
  pending: boolean;
};

export type ChatTurn = UserTurn | AssistantTurn;

function isAssistantTurn(turn: ChatTurn): turn is AssistantTurn {
  return turn.role === "assistant";
}

/** Applies one normalized server stream event to an assistant turn without mutating it. */
export function applyChatStreamEvent(turn: AssistantTurn, event: ChatStreamEvent): AssistantTurn {
  switch (event.type) {
    case "start":
      return { ...turn, provider: event.provider, model: event.model };
    case "context":
      return {
        ...turn,
        includedFiles: event.includedFiles,
        omittedFiles: event.omittedFiles,
        truncated: event.truncated,
      };
    case "text_delta":
      return { ...turn, content: turn.content + event.text };
    case "tool_call":
      return {
        ...turn,
        toolCalls: [...turn.toolCalls, { id: event.id, name: event.name, arguments: event.arguments }],
      };
    case "usage":
      return { ...turn, usage: event.usage };
    case "done":
      return { ...turn, finishReason: event.finishReason, durationMs: event.durationMs };
    case "error":
      return { ...turn, error: event.message };
    default:
      return turn;
  }
}

function conversationHistory(turns: ChatTurn[]): Array<{ role: "user" | "assistant"; content: string }> {
  const history: Array<{ role: "user" | "assistant"; content: string }> = [];
  for (const turn of turns) {
    if (turn.role === "user") {
      history.push({ role: "user", content: turn.content });
    } else if (turn.content.trim().length > 0) {
      history.push({ role: "assistant", content: turn.content });
    }
  }
  return history.slice(-20);
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Request failed.";
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof (body as { error?: unknown }).error === "string"
    ) {
      return (body as { error: string }).error;
    }
  } catch {
    // Fall through to the generic message when the body is not JSON.
  }
  return "AI request failed.";
}

export type ExistingProjectFile = {
  id: string;
  path: string;
  contentSha256: string;
};

export function AiChatPanel(props: {
  organizationId: string;
  projectId: string;
  attachedFilePath?: string | null;
  existingFiles?: ExistingProjectFile[];
  onApplyProposal?: (proposal: AppChangeProposal) => Promise<void>;
}) {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const nextIdRef = useRef(0);
  const [proposalDiffs, setProposalDiffs] = useState<Record<string, Record<string, AppChangeDiffLine[]>>>({});
  const [proposalStatus, setProposalStatus] = useState<Record<string, { applying: boolean; applied: boolean; error?: string }>>({});

  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    setTurns([]);
    setDraft("");
    setError("");
    setProposalDiffs({});
    setProposalStatus({});
  }, [props.organizationId, props.projectId]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const proposalTurns = turns.filter(
      (turn): turn is AssistantTurn & { proposal: AppChangeProposal } =>
        turn.role === "assistant" && turn.proposal !== undefined,
    );
    if (proposalTurns.length === 0) return;

    void Promise.all(proposalTurns.map(async (turn) => {
      const diffs: Record<string, AppChangeDiffLine[]> = {};
      for (const change of turn.proposal.changes) {
        const existing = props.existingFiles?.find((file) => file.path === change.path);
        let oldContent = "";
        if (existing) {
          try {
            const response = await fetch(
              `/api/projects/${encodeURIComponent(props.projectId)}/files/${encodeURIComponent(existing.id)}?organizationId=${encodeURIComponent(props.organizationId)}`,
            );
            if (response.ok) {
              const body = await response.json() as { content?: unknown };
              if (typeof body.content === "string") oldContent = body.content;
            }
          } catch {
            oldContent = "";
          }
        }
        const newContent = change.action === "delete" ? "" : change.content;
        diffs[change.path] = buildAppChangeDiff(oldContent, newContent);
      }
      return { turnId: turn.id, diffs };
    })).then((resolved) => {
      if (cancelled) return;
      setProposalDiffs((current) => {
        const next = { ...current };
        for (const item of resolved) next[item.turnId] = item.diffs;
        return next;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [turns, props.organizationId, props.projectId, props.existingFiles]);

  function updateAssistant(id: string, updater: (turn: AssistantTurn) => AssistantTurn) {
    setTurns((current) => current.map((turn) => (turn.id === id && isAssistantTurn(turn) ? updater(turn) : turn)));
  }

  async function sendMessage() {
    if (streaming) return;
    const content = draft.trim();
    if (!content) {
      setError("Enter a message for the AI assistant.");
      return;
    }
    if (!props.organizationId || !props.projectId) {
      setError("Select an organization and project first.");
      return;
    }

    setError("");
    const requestId = ++nextIdRef.current;
    const userTurn: UserTurn = { id: `turn-${requestId}-user`, role: "user", content };
    const assistantId = `turn-${requestId}-assistant`;
    const assistantTurn: AssistantTurn = {
      id: assistantId,
      role: "assistant",
      content: "",
      toolCalls: [],
      pending: true,
    };
    const history = conversationHistory([...turns, userTurn]);
    setTurns((current) => [...current, userTurn, assistantTurn]);
    setDraft("");
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      let response: Response;
      try {
        response = await fetch(`/api/projects/${encodeURIComponent(props.projectId)}/ai/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            organizationId: props.organizationId,
            messages: history,
            ...(props.attachedFilePath ? { attachments: [props.attachedFilePath] } : {}),
          }),
          signal: controller.signal,
        });
      } catch (fetchError) {
        if (controller.signal.aborted) {
          updateAssistant(assistantId, (turn) => ({ ...turn, pending: false, error: "Cancelled." }));
          return;
        }
        throw fetchError;
      }

      if (!response.ok) {
        const message = await readErrorMessage(response);
        updateAssistant(assistantId, (turn) => ({ ...turn, pending: false, error: message }));
        return;
      }
      if (!response.body) {
        updateAssistant(assistantId, (turn) => ({ ...turn, pending: false, error: "AI stream was empty." }));
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const consumeLine = (rawLine: string) => {
        const line = rawLine.trim();
        if (!line) return;
        let event: ChatStreamEvent;
        try {
          event = JSON.parse(line) as ChatStreamEvent;
        } catch {
          return;
        }
        updateAssistant(assistantId, (turn) => {
          const updated = applyChatStreamEvent(turn, event);
          if (event.type !== "done") return updated;
          const parsed = parseAppChangeProposal(updated.content);
          if (parsed?.proposal) return { ...updated, proposal: parsed.proposal, proposalError: undefined };
          if (parsed?.error) return { ...updated, proposalError: parsed.error };
          return updated;
        });
      };

      try {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) {
            buffer += decoder.decode();
            break;
          }
          buffer += decoder.decode(chunk.value, { stream: true });
          let newlineIndex: number;
          while ((newlineIndex = buffer.indexOf("\n")) >= 0) {
            const line = buffer.slice(0, newlineIndex);
            buffer = buffer.slice(newlineIndex + 1);
            consumeLine(line);
          }
        }
        if (buffer.trim().length > 0) consumeLine(buffer);
      } catch (streamError) {
        if (controller.signal.aborted) {
          updateAssistant(assistantId, (turn) => ({ ...turn, pending: false, error: "Cancelled." }));
          return;
        }
        throw streamError;
      } finally {
        reader.releaseLock();
      }
    } catch (requestError) {
      updateAssistant(assistantId, (turn) => ({ ...turn, pending: false, error: toErrorMessage(requestError) }));
    } finally {
      updateAssistant(assistantId, (turn) => ({ ...turn, pending: false }));
      if (abortRef.current === controller) abortRef.current = null;
      setStreaming(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendMessage();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      void sendMessage();
    }
  }

  function cancelStream() {
    abortRef.current?.abort();
  }

  async function applyProposal(turn: AssistantTurn & { proposal: AppChangeProposal }) {
    if (!props.onApplyProposal || proposalStatus[turn.id]?.applying || proposalStatus[turn.id]?.applied) return;
    setProposalStatus((current) => ({
      ...current,
      [turn.id]: { applying: true, applied: false },
    }));
    try {
      await props.onApplyProposal(turn.proposal);
      setProposalStatus((current) => ({
        ...current,
        [turn.id]: { applying: false, applied: true },
      }));
    } catch (applyError) {
      setProposalStatus((current) => ({
        ...current,
        [turn.id]: {
          applying: false,
          applied: false,
          error: applyError instanceof Error ? applyError.message : "Could not apply the proposal.",
        },
      }));
    }
  }

  return (
    <section className="ai-chat-panel" aria-label="AI assistant">
      <div className="ai-chat-header">
        <span>AI assistant</span>
        <span className="ai-chat-scope">{props.attachedFilePath ? `Attached: ${props.attachedFilePath}` : "Project context"}</span>
      </div>

      <div className="ai-chat-messages" aria-live="polite">
        {turns.length === 0 ? (
          <p className="ai-chat-empty">
            Ask about the project. File content is sent as untrusted context; tools are not executed yet.
          </p>
        ) : (
          turns.map((turn) =>
            turn.role === "user" ? (
              <article key={turn.id} className="ai-message user">
                <p className="ai-message-content">{turn.content}</p>
              </article>
            ) : (
              <article key={turn.id} className="ai-message assistant">
                {(turn.provider || turn.model) && (
                  <p className="ai-message-meta">
                    {[turn.provider, turn.model].filter(Boolean).join(" · ")}
                  </p>
                )}
                {turn.includedFiles && (
                  <p className="ai-message-meta">
                    Context: {turn.includedFiles.length} included
                    {turn.omittedFiles && turn.omittedFiles.length > 0
                      ? `, ${turn.omittedFiles.length} omitted`
                      : ""}
                    {turn.truncated ? " (truncated)" : ""}
                  </p>
                )}
                {stripAppChangeProposalFence(turn.content).length > 0 && (
                  <p className="ai-message-content">{stripAppChangeProposalFence(turn.content)}</p>
                )}
                {turn.proposalError && (
                  <p className="ai-chat-message-error" role="alert">
                    Invalid app change proposal: {turn.proposalError}
                  </p>
                )}
                {turn.proposal && (
                  <section className="app-change-proposal" aria-label="App change proposal">
                    <strong>{turn.proposal.summary}</strong>
                    <span className="app-change-proposal-note">Review only — applying changes writes project files.</span>
                    {turn.proposal.changes.map((change) => (
                      <details key={change.path} className="app-change-file">
                        <summary>{change.action === "delete" ? "Delete" : "Update"} {change.path}</summary>
                        <pre>
                          {(proposalDiffs[turn.id]?.[change.path] ?? []).map((line, index) => (
                            <span key={`${index}-${line.kind}`} className={`app-change-${line.kind}`}>
                              {line.kind === "remove" ? "- " : line.kind === "add" ? "+ " : "  "}{line.text}{"\n"}
                            </span>
                          ))}
                        </pre>
                      </details>
                    ))}
                    {props.onApplyProposal ? (
                      <button
                        type="button"
                        className="app-change-apply"
                        disabled={proposalStatus[turn.id]?.applying || proposalStatus[turn.id]?.applied}
                        onClick={() => {
                          const proposal = turn.proposal;
                          if (proposal) void applyProposal({ ...turn, proposal });
                        }}
                      >
                        {proposalStatus[turn.id]?.applying
                          ? "Applying…"
                          : proposalStatus[turn.id]?.applied
                            ? "Applied"
                            : "Apply reviewed changes"}
                      </button>
                    ) : (
                      <span className="app-change-proposal-note">Apply is unavailable in this view.</span>
                    )}
                    {proposalStatus[turn.id]?.error && (
                      <p className="ai-chat-message-error" role="alert">{proposalStatus[turn.id]?.error}</p>
                    )}
                  </section>
                )}
                {turn.pending && turn.content.length === 0 && !turn.error && (
                  <p className="ai-message-meta">Waiting for model…</p>
                )}
                {turn.toolCalls.length > 0 && (
                  <ul className="ai-tool-calls" aria-label="Requested tool calls">
                    {turn.toolCalls.map((call) => (
                      <li key={`${call.id}-${call.name}`}>
                        <code>{call.name}</code>
                        <span>{call.arguments}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {turn.usage && (
                  <p className="ai-message-meta">
                    Tokens: {turn.usage.inputTokens} in / {turn.usage.outputTokens} out
                  </p>
                )}
                {turn.finishReason && (
                  <p className="ai-message-meta">
                    Finished: {turn.finishReason}
                    {turn.durationMs !== undefined ? ` in ${turn.durationMs} ms` : ""}
                  </p>
                )}
                {turn.error && (
                  <p className="ai-chat-message-error" role="alert">
                    {turn.error}
                  </p>
                )}
              </article>
            ),
          )
        )}
      </div>

      <form className="ai-chat-form" onSubmit={handleSubmit}>
        <label className="sr-only" htmlFor="ai-chat-input">
          Message to AI assistant
        </label>
        <textarea
          id="ai-chat-input"
          value={draft}
          maxLength={16000}
          placeholder="Ask about this project…"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKeyDown}
          disabled={streaming}
        />
        <div className="ai-chat-actions">
          {streaming ? (
            <button type="button" onClick={cancelStream}>
              Cancel
            </button>
          ) : (
            <button type="submit" disabled={draft.trim().length === 0}>
              Send
            </button>
          )}
        </div>
      </form>

      {error && (
        <p className="ai-chat-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
