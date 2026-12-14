import type { ProjectDocument } from "./model.js";

export interface ProjectRepository {
  create(project: ProjectDocument): Promise<ProjectDocument>;
  get(projectId: string): Promise<ProjectDocument | undefined>;
  list(): Promise<ProjectDocument[]>;
  save(project: ProjectDocument, expectedRevision: number): Promise<ProjectDocument>;
}
