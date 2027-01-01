import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AiChatPanel, type ChatStreamEvent } from "./ai-chat-panel";

function ndjsonResponse(events: ChatStreamEvent[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const event of events) {
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8" },
  });
}

function jsonErrorResponse(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("AiChatPanel", () => {
  it("streams assistant text, context, tool calls, usage and finish metadata", async () => {
    const user = userEvent.setup();
    const requests: Array<{ url: string; method: string; body: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        requests.push({
          url,
          method: (init?.method ?? "GET").toUpperCase(),
          body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
        });
        return ndjsonResponse([
          { type: "start", provider: "openai-compatible", model: "test-model" },
          { type: "context", includedFiles: ["src/index.ts"], omittedFiles: ["README.md"], truncated: true },
          { type: "text_delta", text: "Hello" },
          { type: "text_delta", text: " world" },
          { type: "tool_call", id: "call_1", name: "list_project_files", arguments: "{}" },
          { type: "usage", usage: { inputTokens: 12, outputTokens: 4, totalTokens: 16 } },
          { type: "done", finishReason: "tool_calls", durationMs: 42 },
        ]);
      }),
    );

    render(
      <AiChatPanel organizationId="org-1" projectId="project-1" attachedFilePath="src/index.ts" />,
    );

    expect(screen.getByText("Attached: src/index.ts")).toBeInTheDocument();
    const input = screen.getByLabelText("Message to AI assistant");
    await user.type(input, "Explain this file");
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByText("Hello world")).toBeInTheDocument();
    expect(screen.getByText("openai-compatible · test-model")).toBeInTheDocument();
    expect(screen.getByText("Context: 1 included, 1 omitted (truncated)")).toBeInTheDocument();
    expect(screen.getByText("list_project_files")).toBeInTheDocument();
    expect(screen.getByText("Tokens: 12 in / 4 out")).toBeInTheDocument();
    expect(screen.getByText("Finished: tool_calls in 42 ms")).toBeInTheDocument();
    expect(screen.getByLabelText("Message to AI assistant")).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();

    expect(requests).toEqual([
      {
        url: "/api/projects/project-1/ai/chat",
        method: "POST",
        body: {
          organizationId: "org-1",
          messages: [{ role: "user", content: "Explain this file" }],
          attachments: ["src/index.ts"],
        },
      },
    ]);
  });

  it("sends prior turns as history and displays HTTP error responses", async () => {
    const user = userEvent.setup();
    const bodies: unknown[] = [];
    let call = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        if (typeof init?.body === "string") bodies.push(JSON.parse(init.body));
        call += 1;
        if (call === 1) {
          return ndjsonResponse([
            { type: "start", provider: "fake", model: "fake-model" },
            { type: "text_delta", text: "First answer" },
            { type: "done", finishReason: "stop", durationMs: 5 },
          ]);
        }
        return jsonErrorResponse(503, "AI provider is not configured.");
      }),
    );

    render(<AiChatPanel organizationId="org-1" projectId="project-1" />);

    const input = screen.getByLabelText("Message to AI assistant");
    await user.type(input, "First question");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("First answer")).toBeInTheDocument();

    await user.type(input, "Second question");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("AI provider is not configured.");

    expect(bodies[0]).toEqual({
      organizationId: "org-1",
      messages: [{ role: "user", content: "First question" }],
    });
    expect(bodies[1]).toEqual({
      organizationId: "org-1",
      messages: [
        { role: "user", content: "First question" },
        { role: "assistant", content: "First answer" },
        { role: "user", content: "Second question" },
      ],
    });
  });

  it("renders a review-only app change proposal and requires explicit apply", async () => {
    const user = userEvent.setup();
    const applyProposal = vi.fn(async () => undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes("/ai/chat")) {
          return ndjsonResponse([
            { type: "start", provider: "fake", model: "fake-model" },
            {
              type: "text_delta",
              text: 'I propose this update:\n```forge-app-plan\n{"summary":"Update the source value","changes":[{"action":"upsert","path":"src/index.ts","content":"export const value = 2;"}]}\n```',
            },
            { type: "done", finishReason: "stop", durationMs: 8 },
          ]);
        }
        return new Response(JSON.stringify({ content: "export const value = 1;\n" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );

    render(
      <AiChatPanel
        organizationId="org-1"
        projectId="project-1"
        existingFiles={[{ id: "file-1", path: "src/index.ts", contentSha256: "a".repeat(64) }]}
        onApplyProposal={applyProposal}
      />,
    );

    await user.type(screen.getByLabelText("Message to AI assistant"), "Update the value");
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByText("Update the source value")).toBeInTheDocument();
    expect(screen.getByText("I propose this update:")).toBeInTheDocument();
    expect(screen.getByText(/Review only/)).toBeInTheDocument();
    expect(await screen.findByText("- export const value = 1;")).toBeInTheDocument();
    expect(screen.getByText("+ export const value = 2;")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Apply reviewed changes" }));
    await waitFor(() => expect(applyProposal).toHaveBeenCalledTimes(1));
    expect(applyProposal).toHaveBeenCalledWith({
      summary: "Update the source value",
      changes: [{ action: "upsert", path: "src/index.ts", content: "export const value = 2;" }],
    });
    expect(await screen.findByRole("button", { name: "Applied" })).toBeDisabled();
  });

  it("cancels an in-flight request and shows the cancelled state", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_input: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () =>
              reject(new DOMException("Aborted", "AbortError")),
            );
          }),
      ),
    );

    render(<AiChatPanel organizationId="org-1" projectId="project-1" />);

    await user.type(screen.getByLabelText("Message to AI assistant"), "Cancel me");
    await user.click(screen.getByRole("button", { name: "Send" }));
    const cancelButton = await screen.findByRole("button", { name: "Cancel" });
    await user.click(cancelButton);

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Cancelled."));
    expect(screen.getByRole("button", { name: "Send" })).toBeInTheDocument();
    expect(screen.getByLabelText("Message to AI assistant")).toBeEnabled();
  });
});
