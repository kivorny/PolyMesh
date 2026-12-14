import { z } from "zod/v4";

export const MAX_PROJECT_OBJECTS = 500;
export const MAX_PROJECT_MATERIALS = 100;
export const MAX_PROJECT_DOCUMENT_BYTES = 1_000_000;
export const MAX_GEOMETRY_VERTICES = 50_000;
export const MAX_HISTORY_ENTRIES = 100;

const dimension = z.number().finite().min(0.001).max(10_000);
const coordinate = z.number().finite().min(-100_000).max(100_000);
const segments = z.number().int().min(3).max(128);

export const vectorSchema = z.object({
  x: coordinate,
  y: coordinate,
  z: coordinate,
}).strict();

export const transformSchema = z.object({
  position: vectorSchema.optional(),
  rotation: vectorSchema.optional(),
  scale: z.object({
    x: z.number().finite().min(0.001).max(1_000),
    y: z.number().finite().min(0.001).max(1_000),
    z: z.number().finite().min(0.001).max(1_000),
  }).strict().optional(),
}).strict().refine(
  (value) => value.position !== undefined || value.rotation !== undefined || value.scale !== undefined,
  "At least one transform component must be provided.",
);
export type TransformInput = z.input<typeof transformSchema>;

export const primitiveGeometrySchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("cube"),
    width: dimension.default(1),
    height: dimension.default(1),
    depth: dimension.default(1),
  }).strict(),
  z.object({
    type: z.literal("sphere"),
    radius: dimension.default(1),
    widthSegments: z.number().int().min(3).max(128).default(32),
    heightSegments: z.number().int().min(2).max(128).default(16),
  }).strict(),
  z.object({
    type: z.literal("cylinder"),
    radiusTop: dimension.default(1),
    radiusBottom: dimension.default(1),
    height: dimension.default(2),
    radialSegments: segments.default(32),
  }).strict(),
  z.object({
    type: z.literal("plane"),
    width: dimension.default(2),
    height: dimension.default(2),
  }).strict(),
  z.object({
    type: z.literal("torus"),
    radius: dimension.default(1),
    tube: z.number().finite().min(0.001).max(1_000).default(0.25),
    radialSegments: segments.default(16),
    tubularSegments: z.number().int().min(3).max(256).default(48),
  }).strict(),
  z.object({
    type: z.literal("icosahedron"),
    radius: dimension.default(1),
    detail: z.number().int().min(0).max(5).default(1),
  }).strict(),
]);

export const meshGeometrySchema = z.object({
  type: z.literal("mesh"),
  positions: z.array(z.number().finite()).min(9).max(MAX_GEOMETRY_VERTICES * 3),
  indices: z.array(z.number().int().min(0).max(MAX_GEOMETRY_VERTICES - 1)).min(3).max(MAX_GEOMETRY_VERTICES * 3),
  sourceType: z.enum(["cube", "sphere", "cylinder", "plane", "torus", "icosahedron"]).optional(),
}).strict().superRefine((geometry, context) => {
  if (geometry.positions.length % 3 !== 0) {
    context.addIssue({ code: "custom", message: "Positions must contain complete XYZ vertices.", path: ["positions"] });
  }
  if (geometry.indices.length % 3 !== 0) {
    context.addIssue({ code: "custom", message: "Indices must contain complete triangles.", path: ["indices"] });
  }
  const vertexCount = geometry.positions.length / 3;
  if (geometry.indices.some((index) => index >= vertexCount)) {
    context.addIssue({ code: "custom", message: "An index references a vertex outside the geometry.", path: ["indices"] });
  }
});

export const geometrySchema = z.union([primitiveGeometrySchema, meshGeometrySchema]);
export type PrimitiveGeometry = z.infer<typeof primitiveGeometrySchema>;
export type MeshGeometry = z.infer<typeof meshGeometrySchema>;
export type GeometrySpec = z.infer<typeof geometrySchema>;
export type PrimitiveType = PrimitiveGeometry["type"];

export const operationRecordSchema = z.object({
  action: z.string().min(1).max(80),
  at: z.string().datetime(),
  parameters: z.record(z.string(), z.json()),
}).strict();
export type OperationParameters = z.infer<typeof operationRecordSchema>["parameters"];

export const sceneObjectSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(120),
  geometry: geometrySchema,
  transform: z.object({
    position: vectorSchema,
    rotation: vectorSchema,
    scale: z.object({
      x: z.number().finite().min(0.001).max(1_000),
      y: z.number().finite().min(0.001).max(1_000),
      z: z.number().finite().min(0.001).max(1_000),
    }).strict(),
  }).strict(),
  materialIds: z.array(z.string().uuid()).max(MAX_PROJECT_MATERIALS),
  properties: z.record(z.string().max(80), z.union([z.string().max(2_000), z.number().finite(), z.boolean(), z.null()])).refine(
    (properties) => Object.keys(properties).length <= 100,
    "An object can have at most 100 custom properties.",
  ),
  history: z.array(operationRecordSchema).max(MAX_HISTORY_ENTRIES),
}).strict();
export type SceneObject = z.infer<typeof sceneObjectSchema>;

export const materialSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(120),
  color: z.string().regex(/^#[\da-fA-F]{6}$/),
  metalness: z.number().finite().min(0).max(1),
  roughness: z.number().finite().min(0).max(1),
  opacity: z.number().finite().min(0.05).max(1),
}).strict();
export type ProjectMaterial = z.infer<typeof materialSchema>;

export const projectDocumentSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(120),
  description: z.string().max(2_000),
  revision: z.number().int().nonnegative(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  objects: z.record(z.string().uuid(), sceneObjectSchema).refine(
    (objects) => Object.keys(objects).length <= MAX_PROJECT_OBJECTS,
    `A project can contain at most ${MAX_PROJECT_OBJECTS} objects.`,
  ),
  materials: z.record(z.string().uuid(), materialSchema).refine(
    (materials) => Object.keys(materials).length <= MAX_PROJECT_MATERIALS,
    `A project can contain at most ${MAX_PROJECT_MATERIALS} materials.`,
  ),
}).strict();
export type ProjectDocument = z.infer<typeof projectDocumentSchema>;

export function newProjectDocument(name: string, description = ""): ProjectDocument {
  const now = new Date().toISOString();
  return projectDocumentSchema.parse({
    id: crypto.randomUUID(),
    name,
    description,
    revision: 0,
    createdAt: now,
    updatedAt: now,
    objects: {},
    materials: {},
  });
}

export function assertProjectDocumentSize(project: ProjectDocument): void {
  const documentSize = new TextEncoder().encode(JSON.stringify(project)).byteLength;
  if (documentSize > MAX_PROJECT_DOCUMENT_BYTES) {
    throw new RangeError(`A project document is limited to ${MAX_PROJECT_DOCUMENT_BYTES} bytes.`);
  }
}

export function newSceneObject(
  name: string,
  geometry: GeometrySpec,
  transform?: TransformInput,
): SceneObject {
  const validatedTransform = transform ? transformSchema.parse(transform) : undefined;
  return sceneObjectSchema.parse({
    id: crypto.randomUUID(),
    name,
    geometry: structuredClone(geometry),
    transform: {
      position: validatedTransform?.position ?? { x: 0, y: 0, z: 0 },
      rotation: validatedTransform?.rotation ?? { x: 0, y: 0, z: 0 },
      scale: validatedTransform?.scale ?? { x: 1, y: 1, z: 1 },
    },
    materialIds: [],
    properties: {},
    history: [],
  });
}

export function appendHistory(
  object: SceneObject,
  action: string,
  parameters: OperationParameters,
): void {
  object.history.push({ action, at: new Date().toISOString(), parameters });
  if (object.history.length > MAX_HISTORY_ENTRIES) {
    object.history.splice(0, object.history.length - MAX_HISTORY_ENTRIES);
  }
}
