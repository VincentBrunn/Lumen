#!/bin/zsh
# Hero stills: Cycles (Metal GPU, OpenImageDenoise), 3840x2160, no titles. Run from the repo root after animate.py.
# Frames and cameras come from blender/data/shots.json ("stills").
B=/Applications/Blender.app/Contents/MacOS/Blender
S=${1:-192}
mkdir -p blender/out/stills blender/out/logs
r() {  # name frame camera exposure [blend]. Cycles adds bounce light, so wide shots of the white product are exposed down.
  $B -b ${5:-blender/scenes/film.blend} --python blender/scripts/render.py -- --engine cycles --res 3840x2160 --samples $S --overwrite \
     --frames $2 --camera "$3" --py "scene.view_settings.exposure=$4" --out blender/out/stills/$1_ >> blender/out/logs/stills.log 2>&1
  mv blender/out/stills/$1_$(printf %04d $2).png blender/out/stills/$1.png
}
r hero_cover_on 289 "Cam s2" -0.6
r exploded 601 "Cam s3" 0
r probe_head_macro 1151 "Cam still macro" -0.2
r phantom_map 2029 "Cam still map" 0
[ -f blender/out/film_light.blend ] && r hero_light_look 289 "Cam s2" -0.6 blender/out/film_light.blend
echo STILLS_DONE >> blender/out/logs/stills.log
