#!/bin/zsh
# Final render: 1920x1080 EEVEE, PNG per frame into blender/out/frames/. Resumable (existing frames are skipped).
# Odd frames first, then even ones, so a usable half-rate film exists if the run is cut short.
# Usage: blender/scripts/render_final.sh [samples] [look]   (run from the repo root; logs to blender/out/logs/final_<look>.log)
#   look = paper (deck theme: scenes/film_paper.blend -> out/frames_paper) or dark (scenes/film.blend -> out/frames)
B=/Applications/Blender.app/Contents/MacOS/Blender
S=${1:-32}
LOOK=${2:-paper}
if [ "$LOOK" = "dark" ]; then BLEND=blender/scenes/film.blend; FR=blender/out/frames; else BLEND=blender/scenes/film_$LOOK.blend; FR=blender/out/frames_$LOOK; fi
LOG=blender/out/logs/final_$LOOK.log
mkdir -p $FR blender/out/logs
for pass in "1-2041" "2-2040"; do
  for attempt in 1 2 3 4 5 6; do
    echo "PASS $pass attempt $attempt $(date)" >> $LOG
    find $FR -name "*.png" -size 0 -delete
    $B -b $BLEND --python blender/scripts/render.py -- --engine eevee --res 1920x1080 --samples $S --step 2 --out $FR/ --frames $pass >> $LOG 2>&1
    if tail -5 $LOG | grep -q "^RENDERED"; then break; fi
    echo "BLENDER DIED, restarting" >> $LOG
  done
done
echo "FINAL DONE $(date)" >> $LOG
