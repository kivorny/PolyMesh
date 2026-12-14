---
name: architecture
description: Block out architectural spaces and modular structures with PolyMesh tools.
---

# PolyMesh Architecture

Use consistent world units and named modular objects to block out rooms, buildings, and simple environments.

## Workflow

1. Create a project with a brief description of the space and retain its ID.
2. Create floor slabs with `create_cube` for thickness or `create_plane` for a flat surface.
3. Add walls, columns, openings, and repeated components with `create_cube` and `create_cylinder`; set their placements using `transform_object`.
4. Use `extrude_geometry` to turn a plane primitive into a prism. It currently extrudes the rectangular plane boundary.
5. Use `list_objects` to review the scene and `get_object` for complete object data. Save the project after each level or room.
6. Export to OBJ when a mesh handoff is needed.

## Example

Create a plane named `Room footprint` with width 8 and height 6, then extrude it:

```json
{
  "project_id": "<project-id>",
  "object_id": "<plane-object-id>",
  "distance": 0.2
}
```

Create wall cubes separately and position them along the footprint. A plane extrusion only creates a prism from its rectangular outline; it does not produce wall openings or architectural details.

## Good practices

- Use the same unit convention throughout a project and record it in the project description.
- Keep repeated parts separate and use explicit names such as `North wall` and `Column 01`.
- Check wall thickness and overlap before attempting a Boolean cut.
- Work in bounded increments and verify object IDs after creating groups of parts.

## Current limits

- There are no architectural constraints, parametric walls, doors/windows, lighting rigs, or terrain tools.
- Extrusion is limited to plane primitives; Boolean operations require suitable closed solids.
- The viewer displays geometry and materials, not a fully configured architectural render.
