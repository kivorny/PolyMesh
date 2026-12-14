import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod/v4";
import { ProjectConflictError, ProjectNotFoundError } from "./errors.js";
import { assertProjectDocumentSize, projectDocumentSchema, type ProjectDocument } from "./model.js";
import type { ProjectRepository } from "./repository.js";

const MAX_PROJECTS_PER_FILE = 1_000;
const MAX_PROJECT_FILE_BYTES = 50_000_000;
const projectFileSchema = z.array(projectDocumentSchema).max(MAX_PROJECTS_PER_FILE);

export class JsonProjectRepository implements ProjectRepository {
  private projects: Map<string, ProjectDocument> | undefined;
  private initialization: Promise<void> | undefined;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(readonly filePath: string) {}

  async create(project: ProjectDocument): Promise<ProjectDocument> {
    return this.exclusive(async () => {
      await this.initialize();
      const current = this.projects;
      if (!current) throw new Error("Project storage was not initialized.");
      if (current.size >= MAX_PROJECTS_PER_FILE) {
        throw new Error(`Local storage is limited to ${MAX_PROJECTS_PER_FILE} projects.`);
      }
      if (current.has(project.id)) throw new Error("Project ID already exists.");
      const validated = projectDocumentSchema.parse(project);
      assertProjectDocumentSize(validated);
      current.set(project.id, structuredClone(validated));
      try {
        await this.persist();
      } catch (error) {
        current.delete(project.id);
        throw error;
      }
      return structuredClone(validated);
    });
  }

  async get(projectId: string): Promise<ProjectDocument | undefined> {
    await this.initialize();
    const project = this.projects?.get(projectId);
    return project ? structuredClone(project) : undefined;
  }

  async list(): Promise<ProjectDocument[]> {
    await this.initialize();
    return [...(this.projects?.values() ?? [])].map((project) => structuredClone(project));
  }

  async save(project: ProjectDocument, expectedRevision: number): Promise<ProjectDocument> {
    return this.exclusive(async () => {
      await this.initialize();
      const current = this.projects;
      const existing = current?.get(project.id);
      if (!current || !existing) throw new ProjectNotFoundError(project.id);
      if (existing.revision !== expectedRevision || project.revision !== expectedRevision + 1) {
        throw new ProjectConflictError();
      }

      const validated = projectDocumentSchema.parse(project);
      assertProjectDocumentSize(validated);
      current.set(project.id, structuredClone(validated));
      try {
        await this.persist();
      } catch (error) {
        current.set(project.id, existing);
        throw error;
      }
      return structuredClone(validated);
    });
  }

  private async initialize(): Promise<void> {
    if (!this.initialization) this.initialization = this.loadFromDisk();
    await this.initialization;
  }

  private async loadFromDisk(): Promise<void> {
    try {
      const fileInfo = await stat(this.filePath);
      if (fileInfo.size > MAX_PROJECT_FILE_BYTES) {
        throw new Error(`Local project file exceeds the ${MAX_PROJECT_FILE_BYTES} byte limit.`);
      }
      const serialized = await readFile(this.filePath, "utf8");
      const projects = projectFileSchema.parse(JSON.parse(serialized));
      projects.forEach(assertProjectDocumentSize);
      this.projects = new Map(projects.map((project) => [project.id, project]));
    } catch (error) {
      if (isMissingFile(error)) {
        this.projects = new Map();
        return;
      }
      throw new Error(`Could not load PolyMesh project data from ${this.filePath}.`, { cause: error });
    }
  }

  private async persist(): Promise<void> {
    const projects = [...(this.projects?.values() ?? [])];
    const serialized = JSON.stringify(projects);
    if (Buffer.byteLength(serialized, "utf8") > MAX_PROJECT_FILE_BYTES) {
      throw new Error(`Local project storage is limited to ${MAX_PROJECT_FILE_BYTES} bytes.`);
    }
    const temporaryPath = `${this.filePath}.${process.pid}.${randomUUID()}.tmp`;
    await mkdir(dirname(this.filePath), { recursive: true });

    try {
      await writeFile(temporaryPath, serialized, { encoding: "utf8", mode: 0o600, flag: "wx" });
      await rename(temporaryPath, this.filePath);
    } catch (error) {
      await unlink(temporaryPath).catch((cleanupError: unknown) => {
        if (!isMissingFile(cleanupError)) throw cleanupError;
      });
      throw new Error("Could not persist PolyMesh project data.", { cause: error });
    }
  }

  private async exclusive<T>(operation: () => Promise<T>): Promise<T> {
    let release = (): void => {};
    const previous = this.writeQueue;
    this.writeQueue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await operation();
    } finally {
      release();
    }
  }
}

function isMissingFile(error: unknown): boolean {
  return typeof error === "object"
    && error !== null
    && "code" in error
    && error.code === "ENOENT";
}
