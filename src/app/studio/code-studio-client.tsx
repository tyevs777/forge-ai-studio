"use client";

import { useEffect, useState, type FormEvent, type KeyboardEvent } from "react";
import { AiChatPanel } from "./ai-chat-panel";
import type { AppChangeProposal } from "./app-change-proposal";
import { STATIC_WEB_STARTER_FILES } from "./static-web-starter";

export const MAX_FILE_CONTENT_BYTES = 512 * 1024;

type Organization = {
  id: string;
  name: string;
  slug: string;
  role: "owner" | "admin" | "member";
};

type Project = {
  id: string;
  organizationId: string;
  name: string;
  description: string;
  status: "active" | "archived";
};

type ProjectFile = {
  id: string;
  organizationId: string;
  projectId: string;
  path: string;
  contentSha256: string;
  sizeBytes: number;
  updatedAt: string;
};

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Request failed.";
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
  } catch {
    throw new Error("Could not reach the server. Try again.");
  }
  let body: unknown = null;
  if (response.status !== 204) {
    try {
      body = await response.json();
    } catch {
      body = null;
    }
  }
  if (!response.ok) {
    const message =
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof (body as { error?: unknown }).error === "string"
        ? (body as { error: string }).error
        : "Request failed.";
    throw new Error(message);
  }
  return body as T;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function sortFiles(files: ProjectFile[]): ProjectFile[] {
  return [...files].sort((first, second) => first.path.localeCompare(second.path) || first.id.localeCompare(second.id));
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function CodeStudioClient() {
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [organizationsLoaded, setOrganizationsLoaded] = useState(false);
  const [selectedOrgId, setSelectedOrgId] = useState("");
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [filesLoaded, setFilesLoaded] = useState(false);
  const [isCreatingStarter, setIsCreatingStarter] = useState(false);
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [loadedSha, setLoadedSha] = useState("");
  const [content, setContent] = useState("");
  const [savedContent, setSavedContent] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  const [orgName, setOrgName] = useState("");
  const [orgSlug, setOrgSlug] = useState("");
  const [projectName, setProjectName] = useState("");
  const [projectDescription, setProjectDescription] = useState("");
  const [newFilePath, setNewFilePath] = useState("");

  const selectedOrg = organizations.find((organization) => organization.id === selectedOrgId) ?? null;
  const selectedProject = projects.find((project) => project.id === selectedProjectId) ?? null;
  const selectedFile = files.find((file) => file.id === selectedFileId) ?? null;
  const isDirty = selectedFile !== null && content !== savedContent;

  function resetEditor() {
    setSelectedFileId(null);
    setContent("");
    setSavedContent("");
    setLoadedSha("");
  }

  useEffect(() => {
    let cancelled = false;
    requestJson<{ organizations: Organization[] }>("/api/organizations")
      .then((data) => {
        if (cancelled) return;
        setOrganizations(data.organizations);
        setOrganizationsLoaded(true);
        setSelectedOrgId((current) => current || data.organizations[0]?.id || "");
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;
        setOrganizationsLoaded(true);
        setError(errorMessage(loadError));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedOrgId) return;
    let cancelled = false;
    requestJson<{ projects: Project[] }>(`/api/projects?organizationId=${encodeURIComponent(selectedOrgId)}`)
      .then((data) => {
        if (cancelled) return;
        setProjects(data.projects);
        setSelectedProjectId(data.projects[0]?.id ?? "");
        setFiles([]);
        resetEditor();
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;
        setError(errorMessage(loadError));
      });
    return () => {
      cancelled = true;
    };
  }, [selectedOrgId]);

  useEffect(() => {
    if (!selectedOrgId || !selectedProjectId || !projects.some((project) => project.id === selectedProjectId)) {
      return;
    }
    let cancelled = false;
    requestJson<{ files: ProjectFile[] }>(
      `/api/projects/${encodeURIComponent(selectedProjectId)}/files?organizationId=${encodeURIComponent(selectedOrgId)}`,
    )
      .then((data) => {
        if (cancelled) return;
        setFiles(sortFiles(data.files));
        setFilesLoaded(true);
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;
        setFilesLoaded(false);
        setError(errorMessage(loadError));
      });
    return () => {
      cancelled = true;
    };
  }, [selectedOrgId, selectedProjectId, projects]);

  function handleOrganizationChange(organizationId: string) {
    setStatus("");
    setError("");
    setProjects([]);
    setSelectedProjectId("");
    setFiles([]);
    setFilesLoaded(false);
    resetEditor();
    setSelectedOrgId(organizationId);
  }

  function handleProjectChange(projectId: string) {
    setStatus("");
    setError("");
    setFiles([]);
    setFilesLoaded(false);
    resetEditor();
    setSelectedProjectId(projectId);
  }

  async function createOrganization(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = orgName.trim();
    const slug = orgSlug.trim();
    if (!name || !slug) {
      setError("Organization name and slug are required.");
      return;
    }
    setStatus("");
    setError("");
    try {
      const data = await requestJson<{ organization: Organization }>("/api/organizations", {
        method: "POST",
        body: JSON.stringify({ name, slug }),
      });
      const created = { ...data.organization, role: "owner" as const };
      setOrganizations((current) => [...current, created]);
      setOrgName("");
      setOrgSlug("");
      setStatus("Organization created.");
      setSelectedOrgId(created.id);
    } catch (createError) {
      setError(errorMessage(createError));
    }
  }

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedOrgId) return;
    const name = projectName.trim();
    if (!name) {
      setError("Project name is required.");
      return;
    }
    setStatus("");
    setError("");
    try {
      const data = await requestJson<{ project: Project }>("/api/projects", {
        method: "POST",
        body: JSON.stringify({
          organizationId: selectedOrgId,
          name,
          description: projectDescription.trim() || undefined,
        }),
      });
      setProjects((current) => [data.project, ...current]);
      setProjectName("");
      setProjectDescription("");
      setStatus("Project created.");
      setFiles([]);
      setFilesLoaded(false);
      resetEditor();
      setSelectedProjectId(data.project.id);
    } catch (createError) {
      setError(errorMessage(createError));
    }
  }

  async function createFile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedOrgId || !selectedProjectId) return;
    const path = newFilePath.trim();
    if (!path) {
      setError("File path is required.");
      return;
    }

    setStatus("");
    setError("");
    try {
      const data = await requestJson<{ file: ProjectFile }>(
        `/api/projects/${encodeURIComponent(selectedProjectId)}/files`,
        {
          method: "POST",
          body: JSON.stringify({ organizationId: selectedOrgId, path, content: "" }),
        },
      );
      setFiles((current) => sortFiles([...current, data.file]));
      setSelectedFileId(data.file.id);
      setContent("");
      setSavedContent("");
      setLoadedSha(data.file.contentSha256);
      setNewFilePath("");
      setStatus(`Created ${data.file.path}.`);
    } catch (createError) {
      setError(errorMessage(createError));
    }
  }

  async function createStaticStarter() {
    if (!selectedOrgId || !selectedProjectId || !filesLoaded || files.length > 0 || isCreatingStarter) return;
    setStatus("");
    setError("");
    setIsCreatingStarter(true);
    const created: ProjectFile[] = [];
    try {
      for (const starter of STATIC_WEB_STARTER_FILES) {
        const data = await requestJson<{ file: ProjectFile }>(
          `/api/projects/${encodeURIComponent(selectedProjectId)}/files`,
          {
            method: "POST",
            body: JSON.stringify({
              organizationId: selectedOrgId,
              path: starter.path,
              content: starter.content,
            }),
          },
        );
        created.push(data.file);
      }
      setFiles(sortFiles(created));
      const firstFile = created[0];
      const firstStarter = STATIC_WEB_STARTER_FILES.find((starter) => starter.path === firstFile.path);
      if (firstStarter) {
        setSelectedFileId(firstFile.id);
        setContent(firstStarter.content);
        setSavedContent(firstStarter.content);
        setLoadedSha(firstFile.contentSha256);
      }
      setStatus("Created static web starter app. Code has not been run.");
    } catch (createError) {
      if (created.length > 0) {
        setFiles(sortFiles(created));
        setStatus(
          `Created ${created.length} of ${STATIC_WEB_STARTER_FILES.length} starter files. Use Explorer to keep or remove them before resolving the conflict.`,
        );
      }
      setError(errorMessage(createError));
    } finally {
      setIsCreatingStarter(false);
    }
  }

  async function openFile(file: ProjectFile) {
    if (!selectedOrgId || !selectedProjectId) return;
    setStatus("");
    setError("");
    try {
      const data = await requestJson<{ file: ProjectFile; content: string }>(
        `/api/projects/${encodeURIComponent(selectedProjectId)}/files/${encodeURIComponent(file.id)}?organizationId=${encodeURIComponent(selectedOrgId)}`,
      );
      setSelectedFileId(data.file.id);
      setContent(data.content);
      setSavedContent(data.content);
      setLoadedSha(data.file.contentSha256);
      setFiles((current) => current.map((item) => (item.id === data.file.id ? data.file : item)));
      setStatus(`Opened ${data.file.path}.`);
    } catch (openError) {
      setError(errorMessage(openError));
    }
  }

  async function saveFile() {
    if (!selectedOrgId || !selectedProjectId || !selectedFile || !isDirty) return;
    if (new TextEncoder().encode(content).length > MAX_FILE_CONTENT_BYTES) {
      setError(`File content must not exceed ${MAX_FILE_CONTENT_BYTES} bytes.`);
      return;
    }
    setStatus("");
    setError("");
    const contentToSave = content;
    try {
      const data = await requestJson<{ file: ProjectFile }>(
        `/api/projects/${encodeURIComponent(selectedProjectId)}/files/${encodeURIComponent(selectedFile.id)}`,
        {
          method: "PUT",
          body: JSON.stringify({
            organizationId: selectedOrgId,
            content: contentToSave,
            expectedSha256: loadedSha,
          }),
        },
      );
      setFiles((current) => current.map((item) => (item.id === data.file.id ? data.file : item)));
      setLoadedSha(data.file.contentSha256);
      setSavedContent(contentToSave);
      setStatus(`Saved ${data.file.path}.`);
    } catch (saveError) {
      setError(errorMessage(saveError));
    }
  }

  async function applyAppChangeProposal(proposal: AppChangeProposal) {
    if (!selectedOrgId || !selectedProjectId) throw new Error("Select an organization and project first.");
    setStatus("");
    setError("");

    const listed = await requestJson<{ files: ProjectFile[] }>(
      `/api/projects/${encodeURIComponent(selectedProjectId)}/files?organizationId=${encodeURIComponent(selectedOrgId)}`,
    );
    let nextFiles = [...listed.files];
    const byPath = new Map(nextFiles.map((file) => [file.path, file] as const));

    let resultingFileCount = nextFiles.length;
    let resultingBytes = nextFiles.reduce((total, file) => total + file.sizeBytes, 0);
    for (const change of proposal.changes) {
      const existing = byPath.get(change.path);
      if (change.action === "delete") {
        if (!existing) throw new Error(`Cannot apply: ${change.path} no longer exists.`);
        resultingFileCount -= 1;
        resultingBytes -= existing.sizeBytes;
      } else {
        const contentBytes = new TextEncoder().encode(change.content).length;
        if (contentBytes > MAX_FILE_CONTENT_BYTES) throw new Error(`${change.path} exceeds the 512 KiB file limit.`);
        if (existing) resultingBytes -= existing.sizeBytes;
        else resultingFileCount += 1;
        resultingBytes += contentBytes;
      }
    }
    if (resultingFileCount > 200) throw new Error("Proposal would exceed the 200-file project limit.");
    if (resultingBytes > 8 * 1024 * 1024) throw new Error("Proposal would exceed the 8 MiB project limit.");

    for (const change of proposal.changes) {
      if (change.action === "delete") {
        const existing = byPath.get(change.path);
        if (!existing) throw new Error(`Cannot apply: ${change.path} no longer exists.`);
        await requestJson<void>(
          `/api/projects/${encodeURIComponent(selectedProjectId)}/files/${encodeURIComponent(existing.id)}?organizationId=${encodeURIComponent(selectedOrgId)}`,
          { method: "DELETE" },
        );
        nextFiles = nextFiles.filter((file) => file.id !== existing.id);
        byPath.delete(change.path);
        if (selectedFileId === existing.id) resetEditor();
      } else {
        const existing = byPath.get(change.path);
        if (existing) {
          const data = await requestJson<{ file: ProjectFile }>(
            `/api/projects/${encodeURIComponent(selectedProjectId)}/files/${encodeURIComponent(existing.id)}`,
            {
              method: "PUT",
              body: JSON.stringify({
                organizationId: selectedOrgId,
                content: change.content,
                expectedSha256: existing.contentSha256,
              }),
            },
          );
          nextFiles = nextFiles.map((file) => file.id === existing.id ? data.file : file);
          byPath.set(change.path, data.file);
          if (selectedFileId === existing.id) {
            setContent(change.content);
            setSavedContent(change.content);
            setLoadedSha(data.file.contentSha256);
          }
        } else {
          const data = await requestJson<{ file: ProjectFile }>(
            `/api/projects/${encodeURIComponent(selectedProjectId)}/files`,
            {
              method: "POST",
              body: JSON.stringify({ organizationId: selectedOrgId, path: change.path, content: change.content }),
            },
          );
          nextFiles = sortFiles([...nextFiles, data.file]);
          byPath.set(change.path, data.file);
        }
      }
    }

    setFiles(sortFiles(nextFiles));
    setStatus(`Applied ${proposal.changes.length} reviewed app change${proposal.changes.length === 1 ? "" : "s"}.`);
  }

  async function deleteFile() {
    if (!selectedOrgId || !selectedProjectId || !selectedFile) return;
    setStatus("");
    setError("");
    try {
      await requestJson<void>(
        `/api/projects/${encodeURIComponent(selectedProjectId)}/files/${encodeURIComponent(selectedFile.id)}?organizationId=${encodeURIComponent(selectedOrgId)}`,
        { method: "DELETE" },
      );
      const deletedPath = selectedFile.path;
      setFiles((current) => current.filter((item) => item.id !== selectedFile.id));
      resetEditor();
      setStatus(`Deleted ${deletedPath}.`);
    } catch (deleteError) {
      setError(errorMessage(deleteError));
    }
  }

  function handleEditorKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      void saveFile();
    }
  }

  return (
    <section className="code-studio" id="studio">
      {!organizationsLoaded ? (
        <p className="studio-loading">Loading organizations…</p>
      ) : organizations.length === 0 ? (
        <div className="studio-onboarding">
          <p className="eyebrow">CODE STUDIO</p>
          <h1>Create your first organization</h1>
          <p className="subtitle">Projects, files and members are scoped to an organization.</p>
          <form className="studio-form" onSubmit={createOrganization}>
            <label htmlFor="organization-name">Organization name</label>
            <input
              id="organization-name"
              value={orgName}
              maxLength={120}
              onChange={(event) => {
                setOrgName(event.target.value);
                setOrgSlug(slugify(event.target.value));
              }}
              placeholder="Acme Studio"
            />
            <label htmlFor="organization-slug">Organization slug</label>
            <input
              id="organization-slug"
              value={orgSlug}
              maxLength={80}
              onChange={(event) => setOrgSlug(event.target.value)}
              placeholder="acme-studio"
            />
            <div className="studio-form-actions">
              <button className="studio-primary" type="submit">
                Create organization
              </button>
            </div>
          </form>
        </div>
      ) : (
        <>
          <div className="studio-controls">
            <label className="studio-select">
              <span>Organization</span>
              <select
                aria-label="Organization"
                value={selectedOrgId}
                disabled={isCreatingStarter}
                onChange={(event) => handleOrganizationChange(event.target.value)}
              >
                {organizations.map((organization) => (
                  <option key={organization.id} value={organization.id}>
                    {organization.name} · {organization.role}
                  </option>
                ))}
              </select>
            </label>
            <label className="studio-select">
              <span>Project</span>
              <select
                aria-label="Project"
                value={selectedProjectId}
                disabled={projects.length === 0 || isCreatingStarter}
                onChange={(event) => handleProjectChange(event.target.value)}
              >
                {projects.length === 0 ? (
                  <option value="">No projects yet</option>
                ) : (
                  projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))
                )}
              </select>
            </label>
            <span className="studio-scope">
              {selectedOrg ? selectedOrg.slug : "No organization"}
              {selectedProject ? ` / ${selectedProject.name}` : ""}
            </span>
          </div>

          {projects.length === 0 ? (
            <div className="studio-onboarding">
              <h2>Create a project in {selectedOrg?.name ?? "this organization"}</h2>
              <p className="subtitle">Files in a project are stored outside the browser and scoped to the organization.</p>
              <form className="studio-form" onSubmit={createProject}>
                <label htmlFor="project-name">Project name</label>
                <input
                  id="project-name"
                  value={projectName}
                  maxLength={120}
                  onChange={(event) => setProjectName(event.target.value)}
                  placeholder="Task board"
                />
                <label htmlFor="project-description">Description</label>
                <input
                  id="project-description"
                  value={projectDescription}
                  maxLength={10000}
                  onChange={(event) => setProjectDescription(event.target.value)}
                  placeholder="Optional description"
                />
                <div className="studio-form-actions">
                  <button className="studio-primary" type="submit">
                    Create project
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <div className="studio-workspace">
              <aside className="file-explorer" aria-label="File explorer">
                <div className="explorer-heading">
                  <span>Explorer</span>
                  <span className="explorer-count">{files.length}</span>
                </div>
                <p className="explorer-project">{selectedProject?.name ?? "Project"}</p>
                {files.length > 0 ? (
                  <ul className="file-list">
                    {files.map((file) => (
                      <li key={file.id}>
                        <button
                          type="button"
                          className={`file-button${file.id === selectedFileId ? " active" : ""}`}
                          aria-current={file.id === selectedFileId ? "true" : undefined}
                          onClick={() => void openFile(file)}
                        >
                          {file.path}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="explorer-empty">No files yet. Create one below.</p>
                )}
                <form className="new-file-form" onSubmit={createFile}>
                  <label className="sr-only" htmlFor="new-file-path">
                    New file path
                  </label>
                  <input
                    id="new-file-path"
                    value={newFilePath}
                    maxLength={1024}
                    disabled={isCreatingStarter}
                    onChange={(event) => setNewFilePath(event.target.value)}
                    placeholder="src/index.ts"
                  />
                  <button type="submit" disabled={isCreatingStarter}>Create file</button>
                </form>
              </aside>

              <section className="editor-panel" aria-label="Editor">
                <div className="editor-toolbar">
                  <span className="editor-path">{selectedFile ? selectedFile.path : "No file open"}</span>
                  <span className="save-state" aria-live="polite">
                    {selectedFile ? (isDirty ? "Unsaved changes" : "Saved") : "Select a file"}
                  </span>
                  <span className="editor-actions">
                    <button type="button" onClick={() => void saveFile()} disabled={!selectedFile || !isDirty}>
                      Save
                    </button>
                    <button type="button" onClick={() => void deleteFile()} disabled={!selectedFile}>
                      Delete file
                    </button>
                  </span>
                </div>
                {selectedFile ? (
                  <textarea
                    className="editor-textarea"
                    aria-label="File content"
                    value={content}
                    spellCheck={false}
                    wrap="off"
                    onChange={(event) => setContent(event.target.value)}
                    onKeyDown={handleEditorKeyDown}
                  />
                ) : (
                  <div className="editor-empty">
                    <p>Select a file from the explorer or create a new one.</p>
                    <span>Text files up to 512 KB are stored in project object storage and indexed in PostgreSQL.</span>
                    {filesLoaded && files.length === 0 && (
                      <div className="app-starter" aria-busy={isCreatingStarter}>
                        <strong>Start with a static web app</strong>
                        <p>Creates editable HTML, CSS and JavaScript files. It does not run or preview code.</p>
                        <button
                          className="studio-primary"
                          type="button"
                          disabled={isCreatingStarter}
                          onClick={() => void createStaticStarter()}
                        >
                          {isCreatingStarter ? "Creating starter…" : "Create static web starter"}
                        </button>
                      </div>
                    )}
                  </div>
                )}
                <div className="editor-footer">
                  <span>{selectedFile ? `${formatBytes(new TextEncoder().encode(content).length)} / ${formatBytes(MAX_FILE_CONTENT_BYTES)}` : "No file open"}</span>
                  <span>Commands and terminal are not connected yet.</span>
                </div>
              </section>

              <AiChatPanel
                key={`${selectedOrgId}:${selectedProjectId}`}
                organizationId={selectedOrgId}
                projectId={selectedProjectId}
                attachedFilePath={selectedFile?.path ?? null}
                existingFiles={files.map((file) => ({ id: file.id, path: file.path, contentSha256: file.contentSha256 }))}
                onApplyProposal={(proposal) => applyAppChangeProposal(proposal)}
              />
            </div>
          )}
        </>
      )}

      <p className="workspace-message studio-message" role="status" aria-live="polite">
        {status || "Project files are saved to organization-scoped storage. Terminal and preview are not connected yet."}
      </p>
      {error && (
        <p className="studio-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
