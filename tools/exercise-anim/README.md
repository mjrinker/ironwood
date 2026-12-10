# Exercise animations (prototype)

Renders an animated, transparent-background loop of an exercise, with the worked muscles
highlighted, using headless Blender (the `bpy` package) and the CC0 MakeHuman body, skeleton
and skin weights. Only the barbell curl exists so far.

```sh
uv venv -p python3.11 .venv && uv pip install -p .venv/bin/python bpy pillow
./fetch-assets.sh
SIZE=512 SAMPLES=32 FRAMES=48 .venv/bin/python curl.py anim   # frames/0000.png ...
.venv/bin/python encode.py                                     # barbell-curl.webp / .gif
.venv/bin/python curl.py still 0 64 128                        # quick stills: pose-<angle>.png
```

- `build.py`: body mesh (lean, muscular male), skeleton from the `.mhskel` joints, skin weights,
  subdivided twice; fitted eyes, painted buzz cut and eyebrows, and workout shorts (a shell over the
  hips and thighs that flares toward the hem and moves with the legs).
- `pose.py`: forward kinematics with world-space rotations (aim, twist, rotate), written to pose bones.
- `curl.py`: the curl itself: pose per elbow angle, muscle masks (biceps primary; brachialis and
  brachioradialis secondary) as mesh attributes. The bar goes in the hole of the closed fist, found
  by searching the posed hand mesh (`grip (...)` in the log gives the clearance; it should be about
  the bar radius, 13 mm). Finger joints (`JOINTS`) and thumb (`THUMB`) can be tuned from the environment.
- `scene.py`: Cycles on the CPU, AgX tone mapping, camera, lights, shadow-catcher floor, materials
  (with short-range ambient occlusion to bring out muscle shapes).

Rendering takes a few seconds a frame on 4 CPU cores. `mh/`, `frames/` and outputs are not committed.

Licences: MakeHuman base mesh, rig, weights and targets are CC0. Blender (bpy) is GPL; the
rendered images are ours to license as we like.
