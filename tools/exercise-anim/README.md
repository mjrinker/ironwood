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

- `build.py`: body mesh (male, muscular), skeleton from the `.mhskel` joints, skin weights, subdivided twice.
- `pose.py`: forward kinematics with world-space rotations (aim, twist, rotate), written to pose bones.
- `curl.py`: the curl itself: pose per elbow angle, barbell in the fist, muscle masks
  (biceps primary; brachialis and brachioradialis secondary) as mesh attributes.
- `scene.py`: Cycles on the CPU, camera, lights, shadow-catcher floor, materials.

Rendering takes a few seconds a frame on 4 CPU cores. `mh/`, `frames/` and outputs are not committed.

Licences: MakeHuman base mesh, rig, weights and targets are CC0. Blender (bpy) is GPL; the
rendered images are ours to license as we like.
