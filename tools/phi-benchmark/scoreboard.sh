#!/bin/zsh
# One detector, all the real-data numbers. usage: ./scoreboard.sh <detector.js> <name> [workers] [quick]
# quick samples slices; a final comparison must use a full run. cwd must be this directory.
det=$1; name=$2; workers=${3:-3}; quick=$4
step=""; perMod=120; trials=18
if [ -n "$quick" ]; then step="CT=4,MR=4,PT=20"; perMod=45; trials=18; fi
STEP=$step node eval-slices.mjs data MIDI-B-Curated-Validation "$det" $name-cur $workers 5 > results/$name.cur.txt 2>&1
node eval-slices.mjs data MIDI-B-Synthetic-Validation "$det" $name-syn $workers 3 '^(DX|CR|MG|US)-' > results/$name.syn.txt 2>&1
node eval-inject.mjs data MIDI-B-Curated-Validation "$det" $name-inj $workers $perMod $trials > results/$name.inj.txt 2>&1
echo "=== $name$( [ -n "$quick" ] && echo ' (quick sample)' )"
echo "--- boxes on curated images (CT, MR, PT have no text, so these are false; US, DX, CR, MG can keep harmless real text)"
grep -A8 "^mod" results/$name.cur.txt | cut -c1-90
[ -z "$quick" ] && echo "--- whole series, after the series logic" && node series-flags.mjs results/$name-cur.json | cut -c1-260
echo "--- regions the curators painted out, on images with fake PHI"
node score-truth.mjs pairs.json results/$name-syn.json | cut -c1-70
echo "--- invented text painted on real slices"
sed -n 1p results/$name.inj.txt | cut -c1-80
grep -E "^(modality|quality|kind|position×quality|inkH)" results/$name.inj.txt | cut -c1-230
node inj-table.mjs results/$name-inj.inject.json | grep -E "^EASY \(|by modality|by value" | cut -c1-210
