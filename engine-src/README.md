# Merlin 3D

Open index.html in a desktop browser with WebGL 2 enabled. No install, build, network request, or asset download is required. Drag to orbit, scroll or pinch to zoom, or focus the canvas and use arrow keys and +/−. Select a lighting preset in the top right.

## Create your own scene

The viewer passes observatory() to Merlin.renderer(canvas, world). Replace that function call with your own scene factory. For example, the following factory creates a floating copper ring above a stone plinth.

```js
function ringGarden() {
  const {group, cylinder, torus, sphere, place} = Merlin;
  return {
    materials: [
      {color: [0.38, 0.31, 0.25]},
      {color: [0.82, 0.39, 0.15]},
      {color: [1.0, 0.68, 0.21], glow: 2}
    ],
    root: group(
      place(cylinder(3, 0.6, 0), 0, 0.5, 0),
      place(torus(1.7, 0.16, 1), 0, 3.0, 0),
      place(sphere(0.6, 2), 0, 3.0, 0)
    )
  };
}
```

## Geometry and rendering

- sphere(radius, material), box([halfX, halfY, halfZ], material, bevel), cylinder(radius, halfHeight, material), torus(majorRadius, tubeRadius, material). A cylinder stands along Y. A torus sits in the XY plane.
- group(...objects) unions solids. cut(solid, cutter) subtracts a solid and keeps the first material. place(object, x, y, z, yaw, roll) adds a transform in world units and radians. Reuse any shape at several placements. Material IDs index the scene's materials array starting at zero.
- engine.js compiles geometry to a GPU distance function when a renderer is created. Recreate the renderer after editing geometry. Camera, time and environment can change independently every frame. Call dispose() when replacing a renderer.
- shader.js implements perspective rays, hit tests, surface normals, soft shadows, contact shading, procedural stone grain, distant ridges, animated ocean reflections and tone mapping.
- renderer.draw({eye, target}, environment, seconds, resolutionScale) draws one frame. eye and target are XYZ arrays. Keep the eye above water, and avoid a view direction parallel to Y. The environment has sun (direction toward the light), fog, zenith and water (linear RGB) arrays. Use the presets in observatory.js as starting points.

## Scope of this version

Designed for compact procedural environments. Scene complexity and pixel count drive rendering cost. The sky, distant ridges and sea are built into this shader. Ridges are a distant backdrop. The navigable camera orbits a fixed target. This version does not implement imported meshes, rigged animation, physics, collision handling, or a visual level editor.
