export const MAX_APP_CHANGE_PROPOSAL_CHANGES = 20;
export const MAX_APP_CHANGE_FILE_BYTES = 512 * 1024;
export const MAX_APP_CHANGE_TOTAL_BYTES = 8 * 1024 * 1024;

export type AppChangeProposalUpsert = {
  action: "upsert";
  path: string;
  content: string;
};

export type AppChangeProposalDelete = {
  action: "delete";
  path: string;
};

export type AppChangeProposalChange = AppChangeProposalUpsert | AppChangeProposalDelete;

export type AppChangeProposal = {
  summary: string;
  changes: AppChangeProposalChange[];
};

export type AppChangeProposalParseResult =
  | { proposal: AppChangeProposal; error?: undefined }
  | { proposal?: undefined; error: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateProjectPath(value: unknown): string {
  if (typeof value !== "string") throw new Error("File path must be a string.");
  if (value.length < 1 || value.length > 1024) throw new Error("File path is too long.");
  if (value.startsWith("/") || value.endsWith("/")) throw new Error("File path must be project-relative.");
  if (/[\u0000-\u001f\u007f\\]/.test(value)) throw new Error("File path contains unsupported characters.");
  const segments = value.split("/");
  if (segments.some((segment) => segment.length === 0 || segment === "." || segment === "..")) {
    throw new Error("File path must be canonical and project-relative.");
  }
  return value;
}

export function extractAppChangeProposalFence(content: string): string | null {
  const matches = [...content.matchAll(/```forge-app-plan\s*\n([\s\S]*?)```/g)];
  return matches.at(-1)?.[1]?.trim() ?? null;
}

export function stripAppChangeProposalFence(content: string): string {
  return content
    .replace(/```forge-app-plan\s*\n[\s\S]*?```/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function parseAppChangeProposal(content: string): AppChangeProposalParseResult | null {
  const fenced = extractAppChangeProposalFence(content);
  if (!fenced) return null;

  try {
    const raw: unknown = JSON.parse(fenced);
    if (!isPlainObject(raw)) throw new Error("Proposal must be a JSON object.");
    if (typeof raw.summary !== "string" || raw.summary.trim().length < 1 || raw.summary.length > 1000) {
      throw new Error("Proposal summary must contain between 1 and 1000 characters.");
    }
    if (!Array.isArray(raw.changes) || raw.changes.length < 1 || raw.changes.length > MAX_APP_CHANGE_PROPOSAL_CHANGES) {
      throw new Error(`Proposal must contain between 1 and ${MAX_APP_CHANGE_PROPOSAL_CHANGES} changes.`);
    }

    const changes: AppChangeProposalChange[] = [];
    const seenPaths = new Set<string>();
    let totalBytes = 0;

    for (const [index, rawChange] of raw.changes.entries()) {
      if (!isPlainObject(rawChange)) throw new Error(`Change ${index + 1} must be an object.`);
      if (rawChange.action !== "upsert" && rawChange.action !== "delete") {
        throw new Error(`Change ${index + 1} has an unsupported action.`);
      }
      const path = validateProjectPath(rawChange.path);
      if (seenPaths.has(path)) throw new Error(`Proposal contains duplicate path: ${path}`);
      seenPaths.add(path);

      if (rawChange.action === "delete") {
        changes.push({ action: "delete", path });
        continue;
      }
      if (typeof rawChange.content !== "string") throw new Error(`Change ${index + 1} content must be a string.`);
      if (rawChange.content.includes("\u0000")) throw new Error(`Change ${index + 1} content cannot contain NUL characters.`);
      const sizeBytes = new TextEncoder().encode(rawChange.content).length;
      if (sizeBytes > MAX_APP_CHANGE_FILE_BYTES) {
        throw new Error(`Change ${index + 1} exceeds the 512 KiB file limit.`);
      }
      totalBytes += sizeBytes;
      if (totalBytes > MAX_APP_CHANGE_TOTAL_BYTES) {
        throw new Error("Proposal exceeds the 8 MiB project content limit.");
      }
      changes.push({ action: "upsert", path, content: rawChange.content });
    }

    return { proposal: { summary: raw.summary.trim(), changes } };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Proposal JSON is invalid.",
    };
  }
}

export type AppChangeDiffLine = {
  kind: "context" | "remove" | "add";
  text: string;
};

export function buildAppChangeDiff(oldContent: string, newContent: string): AppChangeDiffLine[] {
  const oldLines = oldContent === "" ? [] : oldContent.replace(/\r\n/g, "\n").split("\n");
  const newLines = newContent === "" ? [] : newContent.replace(/\r\n/g, "\n").split("\n");

  let prefix = 0;
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const diff: AppChangeDiffLine[] = [];
  for (let index = 0; index < prefix; index += 1) {
    diff.push({ kind: "context", text: oldLines[index] });
  }
  for (let index = prefix; index < oldLines.length - suffix; index += 1) {
    diff.push({ kind: "remove", text: oldLines[index] });
  }
  for (let index = prefix; index < newLines.length - suffix; index += 1) {
    diff.push({ kind: "add", text: newLines[index] });
  }
  for (let index = oldLines.length - suffix; index < oldLines.length; index += 1) {
    diff.push({ kind: "context", text: oldLines[index] });
  }
  return diff;
}
