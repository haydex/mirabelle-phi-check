#!/bin/zsh
# Rebuilds the detector's models from scratch. Run from tools/phi-benchmark/train with
# the validation data in ../data (see ../README.md). Takes a few hours on 12 cores.
set -e
mkdir -p data/rec data/lines models
(cd .. && node bundle-detector.mjs)
node render-corpus.mjs 4000 data/train train
node render-corpus.mjs 800 data/held held
WORKERS=3 node collect.mjs neg data/rec/neg 30 150 15 CT,MR,PT > data/rec/neg.out 2>&1
WORKERS=3 node collect.mjs neg data/rec/negbig 120 150 10 CT,MR,PT > data/rec/negbig.out 2>&1
WORKERS=3 node collect.mjs neg data/rec/negrad 40 0 60 DX,CR,MG,US > data/rec/negrad.out 2>&1
WORKERS=3 node collect.mjs pos data/rec/postrain data/train 0 '{"CT":700,"MR":800,"PT":500,"US":150,"DX":150,"CR":120,"MG":120}' > data/rec/postrain.out 2>&1
WORKERS=3 node collect.mjs pos data/rec/posheld data/held 2 '{"CT":150,"MR":150,"PT":80,"US":30,"DX":20,"CR":20,"MG":20}' 100000 > data/rec/posheld.out 2>&1
NEG_SETS=neg,negbig,negrad HELD_NEG=negbig node --max-old-space-size=8000 train.mjs soft 64 12 models/character-first.json 800000 > models/character-first.out 2>&1
WORKERS=3 node collect.mjs hard data/rec/hard 100000 models/character-first.json > data/rec/hard.out 2>&1
NEG_SETS=neg,negbig,negrad HELD_NEG=negbig HARD_WEIGHT=3 node --max-old-space-size=8000 train.mjs soft 64 16 models/character.json 800000 hard > models/character.out 2>&1
WORKERS=5 node lines-collect.mjs models/character.json data/lines/train 100000 '{"CT":300,"MR":300,"PT":200,"US":50,"DX":40,"CR":30,"MG":30}' data/train 0 > data/lines/train.out 2>&1
WORKERS=5 NO_CLEAN=1 node lines-collect.mjs models/character.json data/lines/held 0 '{"CT":120,"MR":120,"PT":80,"US":20,"DX":20,"CR":15,"MG":15}' data/held 2 > data/lines/held.out 2>&1
node --max-old-space-size=6000 fit-lines.mjs data/lines/train.jsonl models/line.json data/lines/held.jsonl > models/line.out 2>&1
(cd .. && node build-models.mjs train/models/character.json train/models/line.json ../../src/features/phi/textModels.js)
