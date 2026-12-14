---
name: 3d-animation
description: Prepare animation-friendly object layouts while clearly identifying unavailable timeline features.
---

# PolyMesh Animation Preparation

Use this Skill to organize objects and pose-like still states for future animation work. PolyMesh does not currently store animation clips or keyframes; do not claim that a sequence of MCP calls creates a playable animation.

## Workflow

1. Create or open a project and retain its ID.
2. Build the static scene with the primitive creation tools and assign descriptive names to moving parts.
3. Use `transform_object` to set a single current position, rotation, or scale for an object.
4. Call `get_object` to record the current transform and history; `save_project` persists the current scene state.
5. If a sequence of poses is required, ask the user to treat each pose as a separately saved project or capture its transforms externally. Do not overwrite the only desired final state.

## Example

Set a prop to a static pose with `transform_object`:

```json
{
  "project_id": "<project-id>",
  "object_id": "<object-id>",
  "transform": {
    "rotation": {"x": 0, "y": 0.8, "z": 0}
  }
}
```

This changes the object's current transform and records an operation. It does not create a keyframe.

## Good practices

- Keep parts that may move as separate named objects.
- Record any intended sequence outside the project until timeline storage exists.
- Create a separate project for each static pose when preservation matters, rebuilding the required scene parts.
- Confirm each transform with `get_object`.

## Current limits

- Keyframes, animation clips, skeletons, constraints, interpolation, playback, and animation export are not implemented.
- The viewer's optional scene rotation is only a preview control and is not saved as project animation.
