---
name: character-modeling
description: Block out stylized characters from PolyMesh primitives while respecting current rigging limits.
---

# PolyMesh Character Modeling

Use this workflow for rough stylized character blockouts. Assemble readable parts from primitives; do not present the result as a rigged, production-ready character.

## Workflow

1. Create a dedicated project and save its ID.
2. Block out the torso with a sphere or cube; add head, limbs, hands, and feet as separate objects using `create_sphere`, `create_cube`, or `create_cylinder`.
3. Place each part with `transform_object` and use consistent, human-readable names such as `Torso`, `Head`, and `Left arm`.
4. Use `create_material` and `apply_material` to establish a small palette; use `modify_material` for revisions.
5. Use `list_objects` and `get_object` to inspect the assembled character, then save and export the project if needed.

## Example

Create a sphere named `Head`, then place it above the torso using:

```json
{
  "project_id": "<project-id>",
  "object_id": "<head-object-id>",
  "transform": {
    "position": {"x": 0, "y": 1.5, "z": 0},
    "scale": {"x": 0.75, "y": 0.85, "z": 0.7}
  }
}
```

Send the object to `transform_object`. Use the IDs returned by MCP, and keep limbs as separate objects for later edits.

## Good practices

- Start with a small number of large forms; refine silhouette before adding details.
- Mirror left/right placement manually and verify both sides with `list_objects`.
- Keep object count and geometry segment counts within their limits.
- Save after completing each major blockout stage.

## Current limits

- There is no skeletal rig, skinning, pose system, sculpting, or animation timeline.
- These tools assemble and transform separate meshes; they do not automatically join or deform character parts.
- Boolean operations are available for suitable closed solids but are not a substitute for organic sculpting.
