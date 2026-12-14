import {
  McpServer,
  type StandardSchemaWithJSON,
} from "@modelcontextprotocol/server";
import { z } from "zod/v4";
import {
  geometrySchema,
  materialSchema,
  primitiveGeometrySchema,
  projectDocumentSchema,
  sceneObjectSchema,
  transformSchema,
  vectorSchema,
} from "../engine/model.js";
import {
  GeometryOperationError,
  ProjectConflictError,
  ProjectEngine,
  ProjectNotFoundError,
} from "../engine/project-engine.js";
import { SlidingWindowRateLimiter, ToolRateLimitError } from "./rate-limiter.js";

const requestLimiter = new SlidingWindowRateLimiter(120, 60_000);
const booleanLimiter = new SlidingWindowRateLimiter(12, 60_000);
const identifier = z.string().uuid();
const projectReference = z.object({ project_id: identifier.optional() }).strict();
const boundedName = z.string().trim().min(1).max(120);
const dimension = z.number().finite().min(0.001).max(10_000);

const projectSummarySchema = z.object({
  id: identifier,
  name: boundedName,
  description: z.string().max(2_000),
  revision: z.number().int().nonnegative(),
  object_count: z.number().int().min(0),
  material_count: z.number().int().min(0),
  created_at: z.string().datetime(),
  updated_at: z.string().datetime(),
}).strict();

const objectSummarySchema = z.object({
  id: identifier,
  name: boundedName,
  geometry_type: z.string(),
  position: vectorSchema,
  rotation: vectorSchema,
  scale: vectorSchema,
  material_ids: z.array(identifier),
  operation_count: z.number().int().min(0),
}).strict();

const objectResponseSchema = z.object({
  project_id: identifier,
  object: sceneObjectSchema,
}).strict();

const materialResponseSchema = z.object({
  project_id: identifier,
  material: materialSchema,
}).strict();

const projectResponseSchema = z.object({ project: projectSummarySchema }).strict();

type ToolOutput = Record<string, unknown>;

function response<T extends ToolOutput>(structuredContent: T) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(structuredContent) }],
    structuredContent,
  };
}

function errorResponse(error: unknown) {
  if (
    error instanceof GeometryOperationError
    || error instanceof ProjectConflictError
    || error instanceof ProjectNotFoundError
    || error instanceof ToolRateLimitError
  ) {
    return { content: [{ type: "text" as const, text: error.message }], isError: true as const };
  }

  if (error instanceof z.ZodError) {
    return { content: [{ type: "text" as const, text: "The project data failed validation." }], isError: true as const };
  }

  console.error("PolyMesh MCP tool failed.", error);
  return { content: [{ type: "text" as const, text: "The PolyMesh operation failed. Check the server logs." }], isError: true as const };
}

function registerTool<
  Input extends ToolOutput,
  Output extends ToolOutput,
>(
  server: McpServer,
  _engine: ProjectEngine,
  name: string,
  description: string,
  inputSchema: StandardSchemaWithJSON<unknown, Input>,
  outputSchema: StandardSchemaWithJSON<unknown, Output>,
  handler: (input: Input) => Promise<Output>,
  limiter?: SlidingWindowRateLimiter,
): void {
  server.registerTool(
    name,
    { description, inputSchema, outputSchema },
    async (input: Input) => {
      try {
        requestLimiter.consume();
        limiter?.consume();
        const result = await handler(input);
        return response(result);
      } catch (error) {
        return errorResponse(error);
      }
    },
  );
}

function summarizeProject(project: z.infer<typeof projectDocumentSchema>) {
  return {
    id: project.id,
    name: project.name,
    description: project.description,
    revision: project.revision,
    object_count: Object.keys(project.objects).length,
    material_count: Object.keys(project.materials).length,
    created_at: project.createdAt,
    updated_at: project.updatedAt,
  };
}

function summarizeObject(object: z.infer<typeof sceneObjectSchema>) {
  return {
    id: object.id,
    name: object.name,
    geometry_type: object.geometry.type,
    position: object.transform.position,
    rotation: object.transform.rotation,
    scale: object.transform.scale,
    material_ids: object.materialIds,
    operation_count: object.history.length,
  };
}

function geometryInput(
  type: "cube" | "sphere" | "cylinder" | "plane" | "torus",
  values: object,
) {
  return primitiveGeometrySchema.parse({ type, ...values });
}

export function registerPolyMeshTools(server: McpServer, engine: ProjectEngine): void {
  registerTool(
    server, engine, "create_project",
    "Create a persistent 3D project and make it active for this MCP connection.",
    z.object({
      name: boundedName,
      description: z.string().trim().max(2_000).default(""),
    }).strict(),
    projectResponseSchema,
    async ({ name, description }) => ({
      project: summarizeProject(await engine.createProject(name, description)),
    }),
  );

  registerTool(
    server, engine, "open_project",
    "Open an owned project by ID and set it as the active project for this MCP connection.",
    z.object({ project_id: identifier }).strict(),
    projectResponseSchema,
    async ({ project_id }) => ({
      project: summarizeProject(await engine.openProject(project_id)),
    }),
  );

  registerTool(
    server, engine, "save_project",
    "Persist the active project or an owned project by ID. Tool mutations are also saved immediately.",
    projectReference,
    projectResponseSchema,
    async ({ project_id }) => ({
      project: summarizeProject(await engine.saveProject(project_id)),
    }),
  );

  registerTool(
    server, engine, "export_project",
    "Export an owned project as a real Wavefront OBJ mesh with object transforms applied.",
    projectReference,
    z.object({
      project_id: identifier,
      format: z.literal("obj"),
      filename: z.string().min(1),
      content: z.string().max(5_000_000),
    }).strict(),
    async ({ project_id }) => {
      const project = await engine.getProject(project_id);
      return {
        project_id: project.id,
        format: "obj" as const,
        filename: `${project.name.replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 80) || "polymesh-project"}.obj`,
        content: await engine.exportProject(project.id),
      };
    },
  );

  registerTool(
    server, engine, "create_object",
    "Create an object from a validated primitive or bounded triangle mesh.",
    z.object({
      project_id: identifier.optional(),
      name: boundedName,
      geometry: geometrySchema,
      transform: transformSchema.optional(),
    }).strict(),
    objectResponseSchema,
    async ({ project_id, name, geometry, transform }) => {
      const object = await engine.createObject(name, geometry, transform, project_id);
      const project = await engine.getProject(project_id);
      return { project_id: project.id, object };
    },
  );

  registerTool(
    server, engine, "create_cube",
    "Create a real Three.js cube geometry in the active or specified project.",
    z.object({
      project_id: identifier.optional(),
      name: boundedName.default("Cube"),
      width: dimension.default(1),
      height: dimension.default(1),
      depth: dimension.default(1),
    }).strict(),
    objectResponseSchema,
    async ({ project_id, name, width, height, depth }) => {
      const geometry = geometryInput("cube", { width, height, depth });
      const object = await engine.createObject(name, geometry, undefined, project_id);
      const project = await engine.getProject(project_id);
      return { project_id: project.id, object };
    },
  );

  registerTool(
    server, engine, "create_sphere",
    "Create a real Three.js sphere geometry in the active or specified project.",
    z.object({
      project_id: identifier.optional(),
      name: boundedName.default("Sphere"),
      radius: dimension.default(1),
      widthSegments: z.number().int().min(3).max(128).default(32),
      heightSegments: z.number().int().min(2).max(128).default(16),
    }).strict(),
    objectResponseSchema,
    async ({ project_id, name, radius, widthSegments, heightSegments }) => {
      const geometry = geometryInput("sphere", { radius, widthSegments, heightSegments });
      const object = await engine.createObject(name, geometry, undefined, project_id);
      const project = await engine.getProject(project_id);
      return { project_id: project.id, object };
    },
  );

  registerTool(
    server, engine, "create_cylinder",
    "Create a real Three.js cylinder geometry in the active or specified project.",
    z.object({
      project_id: identifier.optional(),
      name: boundedName.default("Cylinder"),
      radiusTop: dimension.default(1),
      radiusBottom: dimension.default(1),
      height: dimension.default(2),
      radialSegments: z.number().int().min(3).max(128).default(32),
    }).strict(),
    objectResponseSchema,
    async ({ project_id, name, radiusTop, radiusBottom, height, radialSegments }) => {
      const geometry = geometryInput("cylinder", { radiusTop, radiusBottom, height, radialSegments });
      const object = await engine.createObject(name, geometry, undefined, project_id);
      const project = await engine.getProject(project_id);
      return { project_id: project.id, object };
    },
  );

  registerTool(
    server, engine, "create_plane",
    "Create a real Three.js plane geometry in the active or specified project.",
    z.object({
      project_id: identifier.optional(),
      name: boundedName.default("Plane"),
      width: dimension.default(2),
      height: dimension.default(2),
    }).strict(),
    objectResponseSchema,
    async ({ project_id, name, width, height }) => {
      const geometry = geometryInput("plane", { width, height });
      const object = await engine.createObject(name, geometry, undefined, project_id);
      const project = await engine.getProject(project_id);
      return { project_id: project.id, object };
    },
  );

  registerTool(
    server, engine, "create_torus",
    "Create a real Three.js torus geometry in the active or specified project.",
    z.object({
      project_id: identifier.optional(),
      name: boundedName.default("Torus"),
      radius: dimension.default(1),
      tube: z.number().finite().min(0.001).max(1_000).default(0.25),
      radialSegments: z.number().int().min(3).max(128).default(16),
      tubularSegments: z.number().int().min(3).max(256).default(48),
    }).strict(),
    objectResponseSchema,
    async ({ project_id, name, radius, tube, radialSegments, tubularSegments }) => {
      const geometry = geometryInput("torus", { radius, tube, radialSegments, tubularSegments });
      const object = await engine.createObject(name, geometry, undefined, project_id);
      const project = await engine.getProject(project_id);
      return { project_id: project.id, object };
    },
  );

  registerTool(
    server, engine, "delete_object",
    "Delete an object from an owned project.",
    z.object({ project_id: identifier.optional(), object_id: identifier }).strict(),
    z.object({ project_id: identifier, object_id: identifier, deleted: z.literal(true) }).strict(),
    async ({ project_id, object_id }) => {
      const result = await engine.deleteObject(object_id, project_id);
      const project = await engine.getProject(project_id);
      return { project_id: project.id, object_id: result.objectId, deleted: true as const };
    },
  );

  registerTool(
    server, engine, "duplicate_object",
    "Deep-clone an object with a fresh UUID and independent transform, properties, geometry, and history.",
    z.object({ project_id: identifier.optional(), object_id: identifier, name: boundedName.optional() }).strict(),
    objectResponseSchema,
    async ({ project_id, object_id, name }) => {
      const object = await engine.duplicateObject(object_id, name, project_id);
      const project = await engine.getProject(project_id);
      return { project_id: project.id, object };
    },
  );

  registerTool(
    server, engine, "get_object",
    "Return the complete validated properties, transforms, materials, and operation history of an object.",
    z.object({ project_id: identifier.optional(), object_id: identifier }).strict(),
    objectResponseSchema,
    async ({ project_id, object_id }) => {
      const object = await engine.getObject(object_id, project_id);
      const project = await engine.getProject(project_id);
      return { project_id: project.id, object };
    },
  );

  registerTool(
    server, engine, "list_objects",
    "List object IDs, geometry types, transforms, materials, and history counts in a project.",
    projectReference,
    z.object({ project_id: identifier, objects: z.array(objectSummarySchema).max(500) }).strict(),
    async ({ project_id }) => {
      const project = await engine.getProject(project_id);
      const objects = await engine.listObjects(project.id);
      return { project_id: project.id, objects: objects.map(summarizeObject) };
    },
  );

  registerTool(
    server, engine, "transform_object",
    "Set one or more validated position, Euler rotation, or positive scale components on an object.",
    z.object({
      project_id: identifier.optional(),
      object_id: identifier,
      transform: transformSchema,
    }).strict(),
    objectResponseSchema,
    async ({ project_id, object_id, transform }) => {
      const object = await engine.transformObject(object_id, transform, project_id);
      const project = await engine.getProject(project_id);
      return { project_id: project.id, object };
    },
  );

  const booleanTools = [
    ["boolean_union", "union", "Combine two closed manifold solids into their geometric union."],
    ["boolean_difference", "difference", "Subtract the operand solid from the target solid."],
    ["boolean_intersection", "intersection", "Keep only the overlapping region of two closed manifold solids."],
  ] as const;

  for (const [name, operation, description] of booleanTools) {
    registerTool(
      server, engine, name, description,
      z.object({
        project_id: identifier.optional(),
        target_object_id: identifier,
        operand_object_id: identifier,
      }).strict(),
      objectResponseSchema,
      async ({ project_id, target_object_id, operand_object_id }) => {
        const object = await engine.booleanOperation(
          target_object_id,
          operand_object_id,
          operation,
          project_id,
        );
        const project = await engine.getProject(project_id);
        return { project_id: project.id, object };
      },
      booleanLimiter,
    );
  }

  registerTool(
    server, engine, "extrude_geometry",
    "Extrude a plane primitive into a closed prism by the requested signed distance.",
    z.object({
      project_id: identifier.optional(),
      object_id: identifier,
      distance: z.number().finite().min(-10_000).max(10_000).refine((value) => value !== 0),
    }).strict(),
    objectResponseSchema,
    async ({ project_id, object_id, distance }) => {
      const object = await engine.extrudeObject(object_id, distance, project_id);
      const project = await engine.getProject(project_id);
      return { project_id: project.id, object };
    },
  );

  registerTool(
    server, engine, "bevel_edges",
    "Create actual rounded bevel geometry on a cube primitive; unsupported geometry is rejected.",
    z.object({
      project_id: identifier.optional(),
      object_id: identifier,
      radius: z.number().finite().min(0.001).max(5_000),
      segments: z.number().int().min(1).max(8).default(3),
    }).strict(),
    objectResponseSchema,
    async ({ project_id, object_id, radius, segments }) => {
      const object = await engine.bevelObject(object_id, radius, segments, project_id);
      const project = await engine.getProject(project_id);
      return { project_id: project.id, object };
    },
  );

  registerTool(
    server, engine, "create_material",
    "Create a reusable physically based material in a project.",
    z.object({
      project_id: identifier.optional(),
      name: boundedName,
      color: z.string().regex(/^#[\da-fA-F]{6}$/).default("#62D9F2"),
      metalness: z.number().finite().min(0).max(1).default(0),
      roughness: z.number().finite().min(0).max(1).default(0.7),
      opacity: z.number().finite().min(0.05).max(1).default(1),
    }).strict(),
    materialResponseSchema,
    async ({ project_id, name, color, metalness, roughness, opacity }) => {
      const material = await engine.createMaterial(name, { color, metalness, roughness, opacity }, project_id);
      const project = await engine.getProject(project_id);
      return { project_id: project.id, material };
    },
  );

  registerTool(
    server, engine, "apply_material",
    "Assign an existing project material to an object.",
    z.object({
      project_id: identifier.optional(),
      object_id: identifier,
      material_id: identifier,
    }).strict(),
    objectResponseSchema,
    async ({ project_id, object_id, material_id }) => {
      const object = await engine.applyMaterial(object_id, material_id, project_id);
      const project = await engine.getProject(project_id);
      return { project_id: project.id, object };
    },
  );

  const materialChanges = z.object({
    name: boundedName.optional(),
    color: z.string().regex(/^#[\da-fA-F]{6}$/).optional(),
    metalness: z.number().finite().min(0).max(1).optional(),
    roughness: z.number().finite().min(0).max(1).optional(),
    opacity: z.number().finite().min(0.05).max(1).optional(),
  }).strict().refine(
    (changes) => Object.values(changes).some((value) => value !== undefined),
    "At least one material property must be provided.",
  );

  registerTool(
    server, engine, "modify_material",
    "Modify one or more validated properties of an existing project material.",
    z.object({
      project_id: identifier.optional(),
      material_id: identifier,
      changes: materialChanges,
    }).strict(),
    materialResponseSchema,
    async ({ project_id, material_id, changes }) => {
      const material = await engine.modifyMaterial(material_id, changes, project_id);
      const project = await engine.getProject(project_id);
      return { project_id: project.id, material };
    },
  );
}
