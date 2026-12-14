---
name: 3d-modeling
description: Plan and build editable 3D projects with PolyMesh MCP tools.
---

# PolyMesh 3D Modeling

Use the PolyMesh MCP server to create a project, build geometry from small validated operations, and leave the project saved with clear object names.

## Workflow

1. Call `create_project` with a concise name and a short purpose.
2. Keep the returned `project.id`; pass it as `project_id` on subsequent calls so work never depends on implicit active-project state.
3. Use `create_cube`, `create_sphere`, `create_cylinder`, `create_plane`, or `create_torus` for common primitives. Use `create_object` when supplying a complete supported geometry schema.
4. Call `list_objects` to inspect IDs and transforms. Use `transform_object` to adjust position, rotation, or positive scale.
5. Use `get_object` before modifying an existing object if its geometry or history is unknown.
6. Call `save_project` after a logical set of edits. Mutations are also persisted immediately.
7. Use `export_project` to produce the currently supported Wavefront OBJ export.

## Example

```json
{
  "name": "Low-poly lantern",
  "description": "A simple lantern assembled from a body, cap, and handle."
}
```

Send that object to `create_project`, then create parts using its returned project ID:

```json
{
  "project_id": "<project-id-from-create_project>",
  "name": "Lantern body",
  "width": 1.2,
  "height": 1.6,
  "depth": 1.2
}
```

Use the second object as input to `create_cube`, then move it with `transform_object`. MCP outputs contain persistent object IDs; keep and reuse them rather than guessing IDs.

## Good practices

- Make one meaningful edit per tool call and verify the result before continuing.
- Use distinct names for parts and avoid building a scene in a single oversized mesh.
- Keep dimensions, coordinates, segment counts, object counts, and material values within the schemas' documented bounds.
- For Boolean operations, use two different closed solids and inspect the result.
- Treat validation and geometry errors as actionable; do not assume a failed operation changed the project.

## Current limits

- Boolean evaluation is real mesh CSG, but works best with closed manifold solids and is subject to triangle limits.
- `extrude_geometry` currently supports plane primitives only; `bevel_edges` currently supports cube primitives only.
- Animation timelines, rigging, sculpting, UV editing, and texture-image workflows are not implemented.
