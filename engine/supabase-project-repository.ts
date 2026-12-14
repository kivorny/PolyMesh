import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod/v4";
import { ProjectConflictError } from "./errors.js";
import { assertProjectDocumentSize, projectDocumentSchema, type ProjectDocument } from "./model.js";
import type { ProjectRepository } from "./repository.js";

const storedProjectSchema = z.object({
  document: projectDocumentSchema,
}).passthrough();

export class SupabaseProjectRepository implements ProjectRepository {
  constructor(private readonly client: SupabaseClient) {}

  async create(project: ProjectDocument): Promise<ProjectDocument> {
    assertProjectDocumentSize(project);
    const { data, error } = await this.client
      .from("polymesh_projects")
      .insert({
        id: project.id,
        name: project.name,
        description: project.description,
        document: project,
        version: project.revision,
      })
      .select("document")
      .single();

    if (error) throw new Error("Could not create the Supabase project.", { cause: error });
    return storedProjectSchema.parse(data).document;
  }

  async get(projectId: string): Promise<ProjectDocument | undefined> {
    const { data, error } = await this.client
      .from("polymesh_projects")
      .select("document")
      .eq("id", projectId)
      .maybeSingle();

    if (error) throw new Error("Could not load the Supabase project.", { cause: error });
    return data ? storedProjectSchema.parse(data).document : undefined;
  }

  async list(): Promise<ProjectDocument[]> {
    const { data, error } = await this.client
      .from("polymesh_projects")
      .select("document")
      .order("updated_at", { ascending: false });

    if (error) throw new Error("Could not list Supabase projects.", { cause: error });
    return z.array(storedProjectSchema).parse(data).map((row) => row.document);
  }

  async save(project: ProjectDocument, expectedRevision: number): Promise<ProjectDocument> {
    assertProjectDocumentSize(project);
    const { data, error } = await this.client
      .from("polymesh_projects")
      .update({
        name: project.name,
        description: project.description,
        document: project,
        version: project.revision,
        updated_at: project.updatedAt,
      })
      .eq("id", project.id)
      .eq("version", expectedRevision)
      .select("document")
      .maybeSingle();

    if (error) throw new Error("Could not save the Supabase project.", { cause: error });
    if (!data) throw new ProjectConflictError();
    return storedProjectSchema.parse(data).document;
  }
}
