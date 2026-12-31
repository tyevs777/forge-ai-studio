import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CodeStudioClient } from "./code-studio-client";

type JsonResponse = { status?: number; body?: unknown };

function jsonResponse({ status = 200, body }: JsonResponse): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const organization = {
  id: "org-1",
  name: "Acme Studio",
  slug: "acme-studio",
  role: "owner" as const,
};

const project = {
  id: "project-1",
  organizationId: "org-1",
  name: "Task board",
  description: "",
  status: "active" as const,
};

const file = {
  id: "file-1",
  organizationId: "org-1",
  projectId: "project-1",
  path: "src/index.ts",
  contentSha256: "a".repeat(64),
  sizeBytes: 20,
  updatedAt: "2026-12-31T12:00:00.000Z",
};

type MockRoute = (request: { url: string; method: string; body: unknown }) => JsonResponse | undefined;

function stubFetch(route: MockRoute) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? "GET").toUpperCase();
    let parsedBody: unknown = null;
    if (typeof init?.body === "string" && init.body.length > 0) {
      parsedBody = JSON.parse(init.body);
    }
    const result = route({ url, method, body: parsedBody });
    if (!result) {
      return jsonResponse({ status: 404, body: { error: "Not mocked." } });
    }
    return jsonResponse(result);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("CodeStudioClient", () => {
  it("onboards a new organization, project and file", async () => {
    const user = userEvent.setup();
    let createdFile = false;
    const fetchMock = stubFetch(({ url, method, body }) => {
      if (url === "/api/organizations" && method === "GET") {
        return { body: { organizations: [] } };
      }
      if (url === "/api/organizations" && method === "POST") {
        return { status: 201, body: { organization: { id: "org-1", name: "Acme Studio", slug: "acme-studio" } } };
      }
      if (url === "/api/projects?organizationId=org-1" && method === "GET") {
        return { body: { projects: createdFile ? [project] : [] } };
      }
      if (url === "/api/projects" && method === "POST") {
        expect(body).toEqual({ organizationId: "org-1", name: "Task board" });
        return { status: 201, body: { project } };
      }
      if (url === "/api/projects/project-1/files?organizationId=org-1" && method === "GET") {
        return { body: { files: [] } };
      }
      if (url === "/api/projects/project-1/files" && method === "POST") {
        expect(body).toEqual({ organizationId: "org-1", path: "src/index.ts", content: "" });
        createdFile = true;
        return { status: 201, body: { file } };
      }
      return undefined;
    });

    render(<CodeStudioClient />);

    expect(await screen.findByRole("heading", { name: "Create your first organization" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("Organization name"), "Acme Studio");
    expect(screen.getByLabelText("Organization slug")).toHaveValue("acme-studio");
    await user.click(screen.getByRole("button", { name: "Create organization" }));

    expect(await screen.findByRole("heading", { name: "Create a project in Acme Studio" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("Project name"), "Task board");
    await user.click(screen.getByRole("button", { name: "Create project" }));

    expect(await screen.findByRole("button", { name: "Create file" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("New file path"), "src/index.ts");
    await user.click(screen.getByRole("button", { name: "Create file" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Created src/index.ts.");
    expect(screen.getByRole("button", { name: "src/index.ts" })).toBeInTheDocument();
    expect(screen.getByLabelText("File content")).toHaveValue("");
    expect(fetchMock).toHaveBeenCalled();
  });

  it("opens, edits, saves with conflict detection and deletes a file", async () => {
    const user = userEvent.setup();
    let fileContent = "export const value = 1;\n";
    let savedSha = file.contentSha256;
    let conflict = false;
    const putBodies: unknown[] = [];
    stubFetch(({ url, method, body }) => {
      if (url === "/api/organizations" && method === "GET") {
        return { body: { organizations: [organization] } };
      }
      if (url === "/api/projects?organizationId=org-1" && method === "GET") {
        return { body: { projects: [project] } };
      }
      if (url === "/api/projects/project-1/files?organizationId=org-1" && method === "GET") {
        return { body: { files: [file] } };
      }
      if (
        url === "/api/projects/project-1/files/file-1?organizationId=org-1" &&
        method === "GET"
      ) {
        return { body: { file: { ...file, contentSha256: savedSha }, content: fileContent } };
      }
      if (url === "/api/projects/project-1/files/file-1" && method === "PUT") {
        putBodies.push(body);
        if (conflict) {
          return {
            status: 409,
            body: { error: "File has changed since it was loaded. Reload and try again." },
          };
        }
        const payload = body as { content: string; expectedSha256: string };
        expect(payload.expectedSha256).toBe(savedSha);
        fileContent = payload.content;
        savedSha = "b".repeat(64);
        return { body: { file: { ...file, contentSha256: savedSha } } };
      }
      if (
        url === "/api/projects/project-1/files/file-1?organizationId=org-1" &&
        method === "DELETE"
      ) {
        return { status: 204, body: undefined };
      }
      return undefined;
    });

    render(<CodeStudioClient />);

    const fileButton = await screen.findByRole("button", { name: "src/index.ts" });
    await user.click(fileButton);
    const editor = await screen.findByLabelText("File content");
    await waitFor(() => expect(editor).toHaveValue("export const value = 1;\n"));
    expect(screen.getByRole("status")).toHaveTextContent("Opened src/index.ts.");

    await user.clear(editor);
    await user.type(editor, "export const value = 2;");
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Saved src/index.ts.");
    expect(putBodies).toEqual([
      {
        organizationId: "org-1",
        content: "export const value = 2;",
        expectedSha256: file.contentSha256,
      },
    ]);

    conflict = true;
    await user.type(editor, " // stale");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "File has changed since it was loaded. Reload and try again.",
    );
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Delete file" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Deleted src/index.ts.");
    expect(screen.queryByRole("button", { name: "src/index.ts" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("File content")).not.toBeInTheDocument();
  });

  it("creates a static starter only after confirming the project is empty", async () => {
    const user = userEvent.setup();
    const createdPaths: string[] = [];
    stubFetch(({ url, method, body }) => {
      if (url === "/api/organizations" && method === "GET") {
        return { body: { organizations: [organization] } };
      }
      if (url === "/api/projects?organizationId=org-1" && method === "GET") {
        return { body: { projects: [project] } };
      }
      if (url === "/api/projects/project-1/files?organizationId=org-1" && method === "GET") {
        return { body: { files: [] } };
      }
      if (url === "/api/projects/project-1/files" && method === "POST") {
        const payload = body as { path: string; content: string };
        createdPaths.push(payload.path);
        expect(payload.content.length).toBeGreaterThan(0);
        return {
          status: 201,
          body: {
            file: {
              ...file,
              id: `file-${createdPaths.length}`,
              path: payload.path,
              contentSha256: String(createdPaths.length).repeat(64).slice(0, 64),
              sizeBytes: new TextEncoder().encode(payload.content).byteLength,
            },
          },
        };
      }
      return undefined;
    });

    render(<CodeStudioClient />);

    await user.click(await screen.findByRole("button", { name: "Create static web starter" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Created static web starter app. Code has not been run.",
    );
    expect(createdPaths).toEqual(["index.html", "styles.css", "app.js"]);
    expect(screen.getByRole("button", { name: "index.html" })).toBeInTheDocument();
    expect((screen.getByLabelText("File content") as HTMLTextAreaElement).value).toContain("<!doctype html>");
  });

  it("does not offer the starter for a project with existing files", async () => {
    stubFetch(({ url, method }) => {
      if (url === "/api/organizations" && method === "GET") {
        return { body: { organizations: [organization] } };
      }
      if (url === "/api/projects?organizationId=org-1" && method === "GET") {
        return { body: { projects: [project] } };
      }
      if (url === "/api/projects/project-1/files?organizationId=org-1" && method === "GET") {
        return { body: { files: [file] } };
      }
      return undefined;
    });

    render(<CodeStudioClient />);

    await screen.findByRole("button", { name: "src/index.ts" });
    expect(screen.queryByRole("button", { name: "Create static web starter" })).not.toBeInTheDocument();
  });

  it("reports a partial starter when a later file conflicts", async () => {
    const user = userEvent.setup();
    const createdPaths: string[] = [];
    stubFetch(({ url, method, body }) => {
      if (url === "/api/organizations" && method === "GET") {
        return { body: { organizations: [organization] } };
      }
      if (url === "/api/projects?organizationId=org-1" && method === "GET") {
        return { body: { projects: [project] } };
      }
      if (url === "/api/projects/project-1/files?organizationId=org-1" && method === "GET") {
        return { body: { files: [] } };
      }
      if (url === "/api/projects/project-1/files" && method === "POST") {
        const payload = body as { path: string };
        if (payload.path === "styles.css") {
          return { status: 409, body: { error: "File already exists." } };
        }
        createdPaths.push(payload.path);
        return { status: 201, body: { file: { ...file, path: payload.path } } };
      }
      return undefined;
    });

    render(<CodeStudioClient />);

    await user.click(await screen.findByRole("button", { name: "Create static web starter" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Created 1 of 3 starter files. Use Explorer to keep or remove them before resolving the conflict.",
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("File already exists.");
    expect(createdPaths).toEqual(["index.html"]);
    expect(screen.getByRole("button", { name: "index.html" })).toBeInTheDocument();
  });

  it("shows server errors when loading organizations fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ status: 500, body: { error: "Internal server error." } })),
    );

    render(<CodeStudioClient />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Internal server error.");
    expect(screen.getByRole("heading", { name: "Create your first organization" })).toBeInTheDocument();
  });
});
