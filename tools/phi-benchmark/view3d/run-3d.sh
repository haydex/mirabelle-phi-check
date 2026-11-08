#!/bin/zsh
# Both 3D checks for one detector file, numbers only. cwd must be tools/phi-benchmark.
# usage: ./view3d/run-3d.sh <detector.js> <name> [flat|screen|all]
#   flat: flattened views, 108 curated CT, MR, PT volumes with painted labels (about 2 min, 3 workers).
#   screen: the real app, 27 volumes, 16 stops each, then labels painted on 17 (about 90 min on a busy machine).
# The app is a private snapshot in view3d/build; rebuild it if the app's PHI code changed:
#   (cd <repo> && npx webpack --mode production --devtool false --output-path tools/phi-benchmark/view3d/build)
det=$1; name=$2; what=${3:-all}
if [ "$what" = flat ] || [ "$what" = all ]; then
  /usr/bin/timeout 1500 node view3d/flat-eval.mjs "$det" "$name" 3 recall > "results/view3d-$name.flat.txt" 2>&1
  echo "=== flattened views: false hits"; node view3d/flat-report.mjs "results/view3d-$name.flat.json" | sed -n 1,5p
  echo "=== flattened views: gates (false | recall)"; node view3d/flat-gates.mjs "results/view3d-$name.flat.json"
  echo "=== flattened views: recall, as the scanner does now"; node view3d/flat-recall.mjs "results/view3d-$name.flat.json"
fi
if [ "$what" = screen ] || [ "$what" = all ]; then
  FP=CT-00977,CT-00973,CT-00613,CT-00643,CT-00791,CT-00873,CT-00915,CT-00565,CT-00901,CT-00763,CT-00821,MR-00345,MR-00721,MR-00967,MR-00301,MR-00771,MR-00837,MR-00961,MR-00269,MR-00777,MR-00205,MR-00605,MR-00297,PT-00043,PT-00125,PT-00249,PT-00277
  PAINT=CT-00791,CT-00873,CT-00901,CT-00763,CT-00643,CT-00613,CT-00977,CT-00973,MR-00771,MR-00345,MR-00837,MR-00269,MR-00777,MR-00605,MR-00721,PT-00277,PT-00249
  /usr/bin/timeout 3000 node view3d/screen-tour.mjs "$det" "$name" $FP > "results/view3d-$name.tour.txt" 2>&1
  /usr/bin/timeout 3000 node view3d/screen-paint.mjs "$det" "$name-flat" $PAINT --geometry=flat > "results/view3d-$name.paintflat.txt" 2>&1
  /usr/bin/timeout 3000 node view3d/screen-paint.mjs "$det" "$name-oblique" $PAINT --geometry=oblique > "results/view3d-$name.paintob.txt" 2>&1
  echo "=== on screen: false hits"; node view3d/screen-report.mjs "results/view3d-$name.screen.json" | sed -n 1,20p
  echo "=== on screen: filters (false | recall)"; node view3d/screen-gates.mjs "results/view3d-$name.screen.json" "results/view3d-$name-flat.paint.json,results/view3d-$name-oblique.paint.json"
  echo "=== on screen: labels"; node view3d/paint-report.mjs "results/view3d-$name-flat.paint.json" "results/view3d-$name-oblique.paint.json"
fi
