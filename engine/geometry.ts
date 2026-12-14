import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Shape,
  SphereGeometry,
  TorusGeometry,
} from "three";
import {
  ADDITION,
  Brush,
  Evaluator,
  INTERSECTION,
  SUBTRACTION,
} from "three-bvh-csg";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import {
  MAX_GEOMETRY_VERTICES,
  type GeometrySpec,
  type MeshGeometry,
  type PrimitiveType,
  type SceneObject,
  meshGeometrySchema,
} from "./model.js";

const MAX_CSG_TRIANGLES = 50_000;

export class GeometryOperationError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "GeometryOperationError";
  }
}
export function createGeometry(specification: GeometrySpec): BufferGeometry {
  if (specification.type === "mesh") return geometryFromMeshData(meshGeometrySchema.parse(specification));

  switch (specification.type) {
    case "cube":
      return new BoxGeometry(specification.width, specification.height, specification.depth);
    case "sphere":
      return new SphereGeometry(specification.radius, specification.widthSegments, specification.heightSegments);
    case "cylinder":
      return new CylinderGeometry(
        specification.radiusTop,
        specification.radiusBottom,
        specification.height,
        specification.radialSegments,
      );
    case "plane":
      return new PlaneGeometry(specification.width, specification.height);
    case "torus":
      return new TorusGeometry(
        specification.radius,
        specification.tube,
        specification.radialSegments,
        specification.tubularSegments,
      );
    case "icosahedron":
      return new IcosahedronGeometry(specification.radius, specification.detail);
  }
}

function geometryFromMeshData(specification: MeshGeometry): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(specification.positions, 3));
  geometry.setIndex(specification.indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function serializeGeometry(geometry: BufferGeometry, sourceType?: PrimitiveType): MeshGeometry {
  const position = geometry.getAttribute("position");
  if (!position || position.count > MAX_GEOMETRY_VERTICES) {
    throw new GeometryOperationError(`Geometry exceeds the ${MAX_GEOMETRY_VERTICES} vertex limit.`);
  }

  const indices = geometry.index
    ? Array.from(geometry.index.array, Number)
    : Array.from({ length: position.count }, (_, index) => index);
  const serialized = meshGeometrySchema.parse({
    type: "mesh",
    positions: Array.from(position.array, Number),
    indices,
    sourceType,
  });

  return serialized;
}

export function createBooleanResult(
  target: SceneObject,
  operand: SceneObject,
  operation: "union" | "difference" | "intersection",
): MeshGeometry {
  const targetGeometry = createGeometry(target.geometry);
  const operandGeometry = createGeometry(operand.geometry);
  const targetTriangles = targetGeometry.index
    ? targetGeometry.index.count / 3
    : targetGeometry.getAttribute("position").count / 3;
  const operandTriangles = operandGeometry.index
    ? operandGeometry.index.count / 3
    : operandGeometry.getAttribute("position").count / 3;

  if (targetTriangles + operandTriangles > MAX_CSG_TRIANGLES) {
    targetGeometry.dispose();
    operandGeometry.dispose();
    throw new GeometryOperationError(`Boolean operations are limited to ${MAX_CSG_TRIANGLES} input triangles.`);
  }

  const material = new MeshBasicMaterial();
  const targetBrush = createBrush(targetGeometry, target, material);
  const operandBrush = createBrush(operandGeometry, operand, material);
  const evaluator = new Evaluator();
  evaluator.useGroups = false;
  evaluator.attributes = ["position", "normal", "uv"];
  let resultGeometry: BufferGeometry | undefined;

  try {
    const operationType = {
      union: ADDITION,
      difference: SUBTRACTION,
      intersection: INTERSECTION,
    }[operation];
    const result = evaluator.evaluate(targetBrush, operandBrush, operationType);
    resultGeometry = result.geometry;
    const resultTriangles = resultGeometry.index
      ? resultGeometry.index.count / 3
      : resultGeometry.getAttribute("position").count / 3;
    if (resultTriangles > MAX_CSG_TRIANGLES) {
      throw new GeometryOperationError(`Boolean result exceeds the ${MAX_CSG_TRIANGLES} triangle limit.`);
    }

    return serializeGeometry(resultGeometry);
  } catch (error) {
    if (error instanceof GeometryOperationError) throw error;
    throw new GeometryOperationError(`Boolean ${operation} failed for these geometries.`, { cause: error });
  } finally {
    targetBrush.disposeCacheData();
    operandBrush.disposeCacheData();
    const geometries = new Set([targetGeometry, operandGeometry, resultGeometry].filter(
      (geometry): geometry is BufferGeometry => geometry !== undefined,
    ));
    geometries.forEach((geometry) => geometry.dispose());
    material.dispose();
  }
}

function createBrush(
  geometry: BufferGeometry,
  object: SceneObject,
  material: MeshBasicMaterial,
): Brush {
  const brush = new Brush(geometry, material);
  brush.position.set(object.transform.position.x, object.transform.position.y, object.transform.position.z);
  brush.rotation.set(object.transform.rotation.x, object.transform.rotation.y, object.transform.rotation.z);
  brush.scale.set(object.transform.scale.x, object.transform.scale.y, object.transform.scale.z);
  brush.updateMatrixWorld(true);
  return brush;
}

export function extrudePlane(object: SceneObject, distance: number): MeshGeometry {
  if (object.geometry.type !== "plane") {
    throw new GeometryOperationError("extrude_geometry currently supports plane geometry only.");
  }

  const { width, height } = object.geometry;
  const shape = new Shape();
  shape.moveTo(-width / 2, -height / 2);
  shape.lineTo(width / 2, -height / 2);
  shape.lineTo(width / 2, height / 2);
  shape.lineTo(-width / 2, height / 2);
  shape.closePath();

  const geometry = new ExtrudeGeometry(shape, {
    depth: Math.abs(distance),
    bevelEnabled: false,
    curveSegments: 1,
    steps: 1,
  });
  if (distance < 0) geometry.translate(0, 0, distance);
  geometry.computeVertexNormals();

  try {
    return serializeGeometry(geometry, "plane");
  } finally {
    geometry.dispose();
  }
}

export function bevelCube(object: SceneObject, radius: number, segments: number): MeshGeometry {
  if (object.geometry.type !== "cube") {
    throw new GeometryOperationError("bevel_edges currently supports cube geometry only.");
  }

  const { width, height, depth } = object.geometry;
  if (radius >= Math.min(width, height, depth) / 2) {
    throw new GeometryOperationError("Bevel radius must be less than half the cube's smallest dimension.");
  }

  const geometry = new RoundedBoxGeometry(width, height, depth, segments, radius);
  try {
    return serializeGeometry(geometry, "cube");
  } finally {
    geometry.dispose();
  }
}

export function exportObjectMesh(object: SceneObject): { positions: number[]; indices: number[] } {
  const geometry = createGeometry(object.geometry);
  const mesh = new Mesh(geometry);
  mesh.position.set(object.transform.position.x, object.transform.position.y, object.transform.position.z);
  mesh.rotation.set(object.transform.rotation.x, object.transform.rotation.y, object.transform.rotation.z);
  mesh.scale.set(object.transform.scale.x, object.transform.scale.y, object.transform.scale.z);
  mesh.updateMatrixWorld(true);
  mesh.geometry.applyMatrix4(mesh.matrixWorld);
  mesh.geometry.computeVertexNormals();

  try {
    const serialized = serializeGeometry(mesh.geometry, object.geometry.type === "mesh" ? undefined : object.geometry.type);
    return { positions: serialized.positions, indices: serialized.indices };
  } finally {
    geometry.dispose();
  }
}
