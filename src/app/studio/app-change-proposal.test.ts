import { describe, expect, it } from "vitest";
import {
  buildAppChangeDiff,
  parseAppChangeProposal,
  stripAppChangeProposalFence,
} from "./app-change-proposal";

describe("app change proposal", () => {
  it("parses a review-only upsert and delete proposal", () => {
    const parsed = parseAppChangeProposal(`Plan summary.
\n\`\`\`forge-app-plan
{"summary":"Update the landing page","changes":[{"action":"upsert","path":"index.html","content":"<h1>Hello</h1>"},{"action":"delete","path":"old.css"}]}
\`\`\``);

    expect(parsed).toEqual({
      proposal: {
        summary: "Update the landing page",
        changes: [
          { action: "upsert", path: "index.html", content: "<h1>Hello</h1>" },
          { action: "delete", path: "old.css" },
        ],
      },
    });
  });

  it("rejects invalid paths, duplicate paths and NUL content", () => {
    expect(parseAppChangeProposal('```forge-app-plan\n{"summary":"Bad","changes":[{"action":"upsert","path":"../secret","content":"x"}]}\n```')?.error)
      .toContain("project-relative");
    expect(parseAppChangeProposal('```forge-app-plan\n{"summary":"Bad","changes":[{"action":"delete","path":"a.txt"},{"action":"delete","path":"a.txt"}]}\n```')?.error)
      .toContain("duplicate path");
    expect(parseAppChangeProposal('```forge-app-plan\n{"summary":"Bad","changes":[{"action":"upsert","path":"a.txt","content":"a\\u0000b"}]}\n```')?.error)
      .toContain("NUL");
  });

  it("builds a readable diff and removes the proposal fence from prose", () => {
    const diff = buildAppChangeDiff("const value = 1;\n", "const value = 2;\n");
    expect(diff).toContainEqual({ kind: "remove", text: "const value = 1;" });
    expect(diff).toContainEqual({ kind: "add", text: "const value = 2;" });

    const content = 'Here is the plan.\n```forge-app-plan\n{"summary":"x","changes":[]}\n```';
    expect(stripAppChangeProposalFence(content)).toBe("Here is the plan.");
  });
});
