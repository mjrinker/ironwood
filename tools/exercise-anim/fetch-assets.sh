#!/bin/sh
# Downloads the MakeHuman assets these scripts use (all released as CC0 by the MakeHuman project).
set -e
cd "$(dirname "$0")"
mkdir -p mh
base=https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data
get() { curl -fsSL -o "mh/$2" "$base/$1"; echo "mh/$2"; }
get 3dobjs/base.obj base.obj
get rigs/default.mhskel default.mhskel
get rigs/default_weights.mhw default_weights.mhw
get targets/macrodetails/universal-male-young-maxmuscle-minweight.target male-maxmuscle-minweight.target
get eyes/high-poly/high-poly.obj eyes.obj
get eyes/high-poly/high-poly.mhclo eyes.mhclo
for t in armslegs/r-upperarm-muscle armslegs/l-upperarm-muscle armslegs/r-lowerarm-muscle armslegs/l-lowerarm-muscle \
         armslegs/r-upperarm-shoulder-muscle armslegs/l-upperarm-shoulder-muscle torso/torso-muscle-pectoral torso/torso-muscle-dorsi; do
  get targets/$t-incr.target $(basename $t)-incr.target; sleep 1
done
for r in african asian caucasian; do get targets/macrodetails/$r-male-young.target $r-male-young.target; done
