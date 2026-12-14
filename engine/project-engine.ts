import {
  assertProjectDocumentSize,
  appendHistory,
  MAX_PROJECT_MATERIALS,
  MAX_PROJECT_OBJECTS,
  newProjectDocument,
  newSceneObject,
  projectDocumentSchema,
  type GeometrySpec,
  type ProjectDocument,
  type ProjectMaterial,
  type SceneObject,
  type TransformInput,
} from "./model.js";
import {
  bevelCube,
  createBooleanResult,
  exportObjectMesh,
  extrudePlane,
  GeometryOperationError,
} from "./geometry.js";
import {
  ProjectConflictError,
  ProjectNotFoundError,
} from "./errors.js";
import type { ProjectRepository } from "./repository.js";

export { GeometryOperationError, ProjectConflictError, ProjectNotFoundError };

export class ProjectEngine {
  private activeProjectId: string | undefined;
  private readonly locks = new Map<string, Promise<void>>();

  constructor(private readonly repository: ProjectRepository) {}

  async createProject(name: string, description = ""): Promise<ProjectDocument> {
    const project = newProjectDocument(name, description);
    assertProjectDocumentSize(project);
    const saved = await this.repository.create(project);
    this.activeProjectId = saved.id;
    return saved;
  }

  async openProject(projectId: string): Promise<ProjectDocument> {
    const project = await this.repository.get(projectId);
    if (!project) throw new ProjectNotFoundError(projectId);
    this.activeProjectId = project.id;
    return project;
  }

  async listProjects(): Promise<ProjectDocument[]> {
    return this.repository.list();
  }

  async getProject(projectId?: string): Promise<ProjectDocument> {
    const id = this.resolveProjectId(projectId);
    const project = await this.repository.get(id);
    if (!project) throw new ProjectNotFoundError(id);
    return project;
  }

  async saveProject(projectId?: string): Promise<ProjectDocument> {
    return this.mutate(projectId, (project) => project);
  }

  async createObject(
    name: string,
    geometry: GeometrySpec,
    transform?: Parameters<typeof newSceneObject>[2],
    projectId?: string,
  ): Promise<SceneObject> {
    return this.mutate(projectId, (project) => {
      if (Object.keys(project.objects).length >= MAX_PROJECT_OBJECTS) {
        throw new GeometryOperationError(`Projects are limited to ${MAX_PROJECT_OBJECTS} objects.`);
      }
      const object = newSceneObject(name, geometry, transform);
      appendHistory(object, "create_object", {
        geometry: geometry.type,
        ...(geometry.type === "mesh"
          ? { vertexCount: geometry.positions.length / 3 }
          : { parameters: geometry }),
      });
      project.objects[object.id] = object;
      return object;
    });
  }

  async deleteObject(objectId: string, projectId?: string): Promise<{ objectId: string }> {
    return this.mutate(projectId, (project) => {
      if (!project.objects[objectId]) throw new ProjectNotFoundError(`object ${objectId}`);
      delete project.objects[objectId];
      return { objectId };
    });
  }

  async duplicateObject(objectId: string, name?: string, projectId?: string): Promise<SceneObject> {
    return this.mutate(projectId, (project) => {
      if (Object.keys(project.objects).length >= MAX_PROJECT_OBJECTS) {
        throw new GeometryOperationError(`Projects are limited to ${MAX_PROJECT_OBJECTS} objects.`);
      }
      const source = project.objects[objectId];
      if (!source) throw new ProjectNotFoundError(`object ${objectId}`);
      const duplicate = structuredClone(source);
      duplicate.id = crypto.randomUUID();
      duplicate.name = name?.trim() || `${source.name} copy`;
      duplicate.history = [];
      appendHistory(duplicate, "duplicate_object", { sourceObjectId: source.id });
      project.objects[duplicate.id] = duplicate;
      return duplicate;
    });
  }

  async getObject(objectId: string, projectId?: string): Promise<SceneObject> {
    const project = await this.getProject(projectId);
    const object = project.objects[objectId];
    if (!object) throw new ProjectNotFoundError(`object ${objectId}`);
    return object;
  }

  async listObjects(projectId?: string): Promise<SceneObject[]> {
    const project = await this.getProject(projectId);
    return Object.values(project.objects).map((object) => structuredClone(object));
  }

  async transformObject(
    objectId: string,
    transform: TransformInput,
    projectId?: string,
  ): Promise<SceneObject> {
    return this.mutate(projectId, (project) => {
      const object = this.requireObject(project, objectId);
      object.transform = {
        ...object.transform,
        ...structuredClone(transform),
      };
      appendHistory(object, "transform_object", transform);
      return object;
    });
  }

  async booleanOperation(
    targetId: string,
    operandId: string,
    operation: "union" | "difference" | "intersection",
    projectId?: string,
  ): Promise<SceneObject> {
    return this.mutate(projectId, (project) => {
      if (targetId === operandId) throw new GeometryOperationError("Boolean operations require two different objects.");
      const target = this.requireObject(project, targetId);
      const operand = this.requireObject(project, operandId);
      target.geometry = createBooleanResult(target, operand, operation);
      target.transform = {
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
      };
      appendHistory(target, `boolean_${operation}`, { operandObjectId: operandId });
      return target;
    });
  }

  async extrudeObject(objectId: string, distance: number, projectId?: string): Promise<SceneObject> {
    return this.mutate(projectId, (project) => {
      const object = this.requireObject(project, objectId);
      object.geometry = extrudePlane(object, distance);
      appendHistory(object, "extrude_geometry", { distance });
      return object;
    });
  }

  async bevelObject(objectId: string, radius: number, segments: number, projectId?: string): Promise<SceneObject> {
    return this.mutate(projectId, (project) => {
      const object = this.requireObject(project, objectId);
      object.geometry = bevelCube(object, radius, segments);
      appendHistory(object, "bevel_edges", { radius, segments });
      return object;
    });
  }

  async createMaterial(
    name: string,
    values: Omit<ProjectMaterial, "id" | "name">,
    projectId?: string,
  ): Promise<ProjectMaterial> {
    return this.mutate(projectId, (project) => {
      if (Object.keys(project.materials).length >= MAX_PROJECT_MATERIALS) {
        throw new GeometryOperationError(`Projects are limited to ${MAX_PROJECT_MATERIALS} materials.`);
      }
      const material: ProjectMaterial = {
        id: crypto.randomUUID(),
        name,
        ...values,
      };
      project.materials[material.id] = material;
      return material;
    });
  }

  async applyMaterial(objectId: string, materialId: string, projectId?: string): Promise<SceneObject> {
    return this.mutate(projectId, (project) => {
      const object = this.requireObject(project, objectId);
      if (!project.materials[materialId]) throw new ProjectNotFoundError(`material ${materialId}`);
      object.materialIds = [materialId];
      appendHistory(object, "apply_material", { materialId });
      return object;
    });
  }

  async modifyMaterial(
    materialId: string,
    changes: Partial<Omit<ProjectMaterial, "id">>,
    projectId?: string,
  ): Promise<ProjectMaterial> {
    return this.mutate(projectId, (project) => {
      const material = project.materials[materialId];
      if (!material) throw new ProjectNotFoundError(`material ${materialId}`);
      Object.assign(material, structuredClone(changes));
      for (const object of Object.values(project.objects)) {
        if (object.materialIds.includes(materialId)) {
          appendHistory(object, "modify_material", { materialId, changes: structuredClone(changes) });
        }
      }
      return material;
    });
  }

  async exportProject(projectId?: string): Promise<string> {
    const project = await this.getProject(projectId);
    const lines: string[] = [`# PolyMesh OBJ export: ${project.name.replace(/[\r\n]/g, " ")}`];
    let vertexOffset = 1;
    const encoder = new TextEncoder();
    let outputBytes = encoder.encode(`${lines[0]}\n`).byteLength;

    const appendLine = (line: string) => {
      outputBytes += encoder.encode(`${line}\n`).byteLength;
      if (outputBytes > 5_000_000) throw new GeometryOperationError("OBJ export is limited to 5 MB.");
      lines.push(line);
    };

    for (const object of Object.values(project.objects)) {
      const mesh = exportObjectMesh(object);
      appendLine(`o ${object.name.replace(/[\r\n]/g, "_")}`);
      for (let index = 0; index < mesh.positions.length; index += 3) {
        appendLine(`v ${mesh.positions[index]} ${mesh.positions[index + 1]} ${mesh.positions[index + 2]}`);
      }
      for (let index = 0; index < mesh.indices.length; index += 3) {
        appendLine(
          `f ${mesh.indices[index] + vertexOffset} ${mesh.indices[index + 1] + vertexOffset} ${mesh.indices[index + 2] + vertexOffset}`,
        );
      }
      vertexOffset += mesh.positions.length / 3;
    }
    return `${lines.join("\n")}\n`;
  }

  private async mutate<T>(
    projectId: string | undefined,
    operation: (project: ProjectDocument) => T,
  ): Promise<T> {
    const id = this.resolveProjectId(projectId);
    return this.withProjectLock(id, async () => {
      const current = await this.repository.get(id);
      if (!current) throw new ProjectNotFoundError(id);
      const draft = structuredClone(current);
      const result = operation(draft);
      draft.revision = current.revision + 1;
      draft.updatedAt = new Date().toISOString();
      const validated = projectDocumentSchema.parse(draft);
      assertProjectDocumentSize(validated);
      await this.repository.save(validated, current.revision);
      return structuredClone(result);
    });
  }

  private requireObject(project: ProjectDocument, objectId: string): SceneObject {
    const object = project.objects[objectId];
    if (!object) throw new ProjectNotFoundError(`object ${objectId}`);
    return object;
  }

  private resolveProjectId(projectId?: string): string {
    const id = projectId ?? this.activeProjectId;
    if (!id) throw new ProjectNotFoundError("active project");
    return id;
  }

  private async withProjectLock<T>(id: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(id) ?? Promise.resolve();
    let release = (): void => {};
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.locks.set(id, current);
    await previous;
    try {
      return await operation();
    } finally {
      release();
      if (this.locks.get(id) === current) this.locks.delete(id);
    }
  }
}
