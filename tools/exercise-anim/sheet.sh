#!/bin/sh
# usage: sheet.sh out.png angles...
cd "$(dirname "$0")"; out=$1; shift
.venv/bin/python - "$out" "$@" <<'PY'
import sys
from PIL import Image
out, angles = sys.argv[1], sys.argv[2:]
ims = []
for a in angles:
    im = Image.open(f'pose-{a}.png').convert('RGBA'); bg = Image.new('RGBA', im.size, (236, 236, 236, 255)); bg.alpha_composite(im); ims.append(bg)
c = Image.new('RGB', (sum(i.width for i in ims), ims[0].height)); x = 0
for i in ims: c.paste(i, (x, 0)); x += i.width
c.save(out)
PY
