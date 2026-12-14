---
name: hard-surface-modeling
description: Create hard-surface forms from PolyMesh primitives and real mesh operations.
---

# PolyMesh Hard-Surface Modeling

Build mechanical and product forms from named primitive parts. Prefer clear proportions and a small set of controlled edits over a single complex operation.

## Workflow

1. Create a project and explicitly retain its returned ID.
2. Block out the main body with `create_cube`; add cylindrical, spherical, or torus details with the corresponding creation tools.
3. Use `transform_object` to position parts. Set only the transform components that need to change.
4. Use `bevel_edges` to create actual rounded geometry on cube objects. Choose a radius below half the smallest cube dimension and a small segment count.
5. Use `boolean_union`, `boolean_difference`, or `boolean_intersection` on two distinct closed solids when a fused, cut, or overlapping shape is needed.
6. Inspect results with `get_object` and `list_objects`, then `save_project` and optionally `export_project`.

## Example sequence

```json
{"project_id":"<project-id>","name":"Enclosure","width":4,"height":2,"depth":3}
```

Create the body with `create_cube`, create a second solid for a cut or detail, then call a Boolean tool using the two returned object IDs. For a cube edge treatment:

```json
{"project_id":"<project-id>","object_id":"<cube-id>","radius":0.12,"segments":3}
```

Send the latter object to `bevel_edges`. Check the returned mesh before applying further operations.

## Good practices

- Keep parts separate until a Boolean is actually needed.
- Avoid coincident surfaces and self-intersections; they can make CSG ambiguous.
- Use bounded dimensions and segment counts. Prefer fewer segments where they achieve the intended silhouette.
- Create a material only after the form is stable, then apply it to the relevant object.

## Current limits

- CSG has input and output triangle caps and expects closed solids.
- Edge beveling is implemented for cube geometry only. Extrusion is implemented for plane geometry only.
- There are no parametric feature trees, constraints, or CAD-precision tolerances.
