import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { computeMeshVolume } from "three-bvh-csg";
import {
  bevelCube,
  createBooleanResult,
  createGeometry,
  exportObjectMesh,
  extrudePlane,
} from "./geometry.js";
import { GeometryOperationError, ProjectEngine } from "./project-engine.js";
import { JsonProjectRepository } from "./project-store.js";
import { newSceneObject, primitiveGeometrySchema } from "./model.js";

const cubeGeometry = primitiveGeometrySchema.parse({ type: "cube", width: 1, height: 1, depth: 1 });

test("boolean union, difference, and intersection change mesh volume", () => {
  const target = newSceneObject("Target", cubeGeometry);
  const operand = newSceneObject("Operand", cubeGeometry, { position: { x: 0.5, y: 0, z: 0 } });

  const union = createGeometry(createBooleanResult(target, operand, "union"));
  const difference = createGeometry(createBooleanResult(target, operand, "difference"));
  const intersection = createGeometry(createBooleanResult(target, operand, "intersection"));

  assert.ok(Math.abs(computeMeshVolume(union) - 1.5) < 0.01);
  assert.ok(Math.abs(computeMeshVolume(difference) - 0.5) < 0.01);
  assert.ok(Math.abs(computeMeshVolume(intersection) - 0.5) < 0.01);
  union.dispose();
  difference.dispose();
  intersection.dispose();
});

test("plane extrusion creates a closed prism with the requested volume", () => {
  const plane = newSceneObject("Floor", primitiveGeometrySchema.parse({ type: "plane", width: 2, height: 2 }));
  const extruded = createGeometry(extrudePlane(plane, 3));

  assert.ok(Math.abs(computeMeshVolume(extruded) - 12) < 0.01);
  extruded.dispose();
});

test("cube bevel changes the stored mesh instead of only recording success", () => {
  const cube = newSceneObject("Beveled", cubeGeometry);
  const beveled = bevelCube(cube, 0.1, 2);
  const original = createGeometry(cubeGeometry);

  assert.equal(beveled.type, "mesh");
  assert.ok(beveled.positions.length > original.getAttribute("position").count * 3);
  original.dispose();
});

test("project objects retain unique identifiers and independent transforms across reloads", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "polymesh-engine-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const filePath = join(directory, "projects.json");
  const engine = new ProjectEngine(new JsonProjectRepository(filePath));
  const project = await engine.createProject("Persistent project");
  const original = await engine.createObject("Cube", cubeGeometry);
  const duplicate = await engine.duplicateObject(original.id);
  await engine.transformObject(duplicate.id, { position: { x: 4, y: 0, z: 0 } });

  assert.notEqual(original.id, duplicate.id);
  assert.notEqual(original.properties, duplicate.properties);
  assert.equal((await engine.getObject(original.id)).transform.position.x, 0);

  const reloaded = new ProjectEngine(new JsonProjectRepository(filePath));
  await reloaded.openProject(project.id);
  assert.equal((await reloaded.getObject(duplicate.id)).transform.position.x, 4);
});

test("OBJ export includes transformed vertices and faces", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "polymesh-export-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const engine = new ProjectEngine(new JsonProjectRepository(join(directory, "projects.json")));
  await engine.createProject("Export scene");
  await engine.createObject("Exported cube", cubeGeometry, { position: { x: 2, y: 0, z: 0 } });
  const project = await engine.getProject();
  const mesh = exportObjectMesh(Object.values(project.objects)[0]);
  const obj = await engine.exportProject();

  assert.ok(mesh.positions.some((value) => Math.abs(value - 2.5) < 0.001));
  assert.match(obj, /^o Exported cube/m);
  assert.match(obj, /^v /m);
  assert.match(obj, /^f /m);
});

test("mesh schema rejects out-of-range indices", () => {
  assert.throws(() => createGeometry({
    type: "mesh",
    positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
    indices: [0, 1, 3],
  }));
});

test("engine persists Boolean geometry, material changes, and operation history", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "polymesh-operations-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const filePath = join(directory, "projects.json");
  const engine = new ProjectEngine(new JsonProjectRepository(filePath));
  const project = await engine.createProject("Operations");
  const target = await engine.createObject("Target", cubeGeometry);
  const operand = await engine.createObject(
    "Operand",
    cubeGeometry,
    { position: { x: 0.5, y: 0, z: 0 } },
  );

  const union = await engine.booleanOperation(target.id, operand.id, "union");
  assert.equal(union.geometry.type, "mesh");
  assert.equal(union.transform.position.x, 0);
  assert.equal(union.history.at(-1)?.action, "boolean_union");

  const material = await engine.createMaterial("Cyan", {
    color: "#62D9F2",
    metalness: 0.4,
    roughness: 0.3,
    opacity: 1,
  });
  await engine.applyMaterial(target.id, material.id);
  await engine.modifyMaterial(material.id, { roughness: 0.6 });

  const saved = await engine.getProject(project.id);
  assert.equal(saved.objects[target.id].materialIds[0], material.id);
  assert.equal(saved.objects[target.id].history.at(-1)?.action, "modify_material");
  assert.equal(saved.materials[material.id].roughness, 0.6);

  const reloaded = new ProjectEngine(new JsonProjectRepository(filePath));
  await reloaded.openProject(project.id);
  assert.equal((await reloaded.getObject(target.id)).geometry.type, "mesh");
  assert.equal((await reloaded.getObject(target.id)).history.at(-1)?.action, "modify_material");
});

test("unsupported geometry operations fail without saving partial changes", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "polymesh-rejected-operation-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const engine = new ProjectEngine(new JsonProjectRepository(join(directory, "projects.json")));
  const project = await engine.createProject("Rejected operation");
  const cube = await engine.createObject("Cube", cubeGeometry);

  await assert.rejects(
    engine.extrudeObject(cube.id, 2),
    (error: unknown) => error instanceof GeometryOperationError,
  );
  const unchanged = await engine.getProject(project.id);
  assert.equal(unchanged.revision, 1);
  assert.equal(unchanged.objects[cube.id].geometry.type, "cube");
});
