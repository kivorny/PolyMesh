---
name: texturing
description: Set and revise physically based material properties in PolyMesh projects.
---

# PolyMesh Materials and Texturing

PolyMesh currently exposes color and basic physically based material parameters, not image-based texturing. Describe this accurately and use materials consistently across objects.

## Workflow

1. Use `create_project` or `open_project`, and keep the project ID.
2. Call `create_material` with a name, six-digit hex color, metalness, roughness, and opacity.
3. Apply the returned material ID to an object with `apply_material`.
4. Use `modify_material` to revise one or more material properties.
5. Use `get_object` and `list_objects` to confirm assignments, and save the project.

## Example

Create a satin blue metal:

```json
{
  "project_id": "<project-id>",
  "name": "Satin blue metal",
  "color": "#3A9DB8",
  "metalness": 0.65,
  "roughness": 0.42,
  "opacity": 1
}
```

Send this to `create_material`, then call `apply_material` with its returned `material.id` and the target object's ID.

## Good practices

- Use valid `#RRGGBB` colors; keep metalness, roughness, and opacity in the inclusive range 0–1 (opacity has a 0.05 minimum).
- Create reusable, named materials instead of repeating nearly identical material definitions.
- Keep opacity at 1 for opaque surfaces.
- Review the material values after modifying them; object history records material application and edits.

## Current limits

- Image textures, texture maps, UV unwrapping, texture painting, and node graphs are not implemented.
- `export_project` currently exports geometry as OBJ and does not include a companion MTL or texture assets.
