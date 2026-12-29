/**
 * The native 3D pane's two shaders. One triangle covers the picture, and for
 * every pixel a ray is marched through the volume, front to back.
 *
 * The march reproduces what vtk.js does for Cornerstone, so a preset looks the
 * same: a value is looked up in the colour and opacity tables, lit from the
 * direction the values change in, and laid over what is already there until
 * the ray is opaque. What is different is the work it leaves out:
 *
 * - bricks that show nothing are jumped over (volumeBricks.js), where vtk.js
 *   samples its way through the air around a patient;
 * - the six extra reads the lighting needs are only made for a sample that
 *   shows, where vtk.js makes them for every sample;
 * - a mask box's glass is only looked at where the ray crosses it. The box is
 *   hollow, so the empty bricks inside are jumped over like any others.
 *
 * Positions are in the volume texture's coordinates (0 to 1 along each axis)
 * and distances along a ray are in millimetres.
 */

export const VERTEX_SHADER = /* glsl */ `#version 300 es
out vec2 vPicture;

void main() {
  // Three corners that cover the picture, from the vertex number alone.
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vPicture = corner * 2.0 - 1.0;
  gl_Position = vec4(vPicture, 0.0, 1.0);
}
`;

/**
 * The most mask boxes whose glass one picture can hold: the previous mask's,
 * the selection's, and the numbered boxes of the Multi mode.
 */
export const MASK_BOX_COUNT = 14;

export const FRAGMENT_SHADER = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler3D;

in vec2 vPicture;
out vec4 outColour;

uniform sampler3D uVolume;
uniform sampler3D uOccupied;
uniform sampler2D uColours;
uniform sampler2D uOpacities;

// The ray through the middle of the picture, and how far a ray shifts to
// reach the picture's right and top edges.
uniform vec3 uRayStart;
uniform vec3 uRayRight;
uniform vec3 uRayUp;
// How far a ray moves per millimetre, and millimetres per unit moved.
uniform vec3 uRayPerMm;
uniform vec3 uMmPerRay;
// The part of the volume worth marching through.
uniform vec3 uBoxLow;
uniform vec3 uBoxHigh;
uniform float uStepMm;
// How many of those steps a ray takes at once. It is 1 unless the look is so
// faint that no ray is ever covered (volumePane.js has when): each sample
// then stands for that many, and covers what they would have together.
uniform float uStretch;

// One brick and one voxel, as shares of the volume.
uniform vec3 uBrick;
uniform vec3 uBrickCount;
uniform vec3 uVoxel;
uniform vec3 uVoxelMm;

// Each table's lowest value, and one over its spread.
uniform vec2 uColourRange;
uniform vec2 uOpacityRange;

// The directions to the light and to the viewer, along the voxel axes.
uniform vec3 uLight;
uniform vec3 uViewer;
// Ambient, diffuse, specular and specular power.
uniform vec4 uShading;
uniform bool uShade;
uniform vec3 uBackground;
// A maximum intensity projection: each ray shows the brightest value it
// passes, through the tables, laid once over what lies behind it.
uniform bool uMaximum;

// A still view is refined by averaging many frames. Each one starts its rays
// at a different depth (the phase, 0 to 1) and at a different place within
// the pixel (the shift, in picture units), so the average has neither the
// grain nor the jagged edges of a single frame. Both are 0 for a single one.
uniform float uGrainPhase;
uniform vec2 uPictureShift;

// Shapes drawn before the volume (a mask box's edges, a SEG's segments):
// their picture, how deep each pixel of it lies, and what the depths 0 and 1
// stand for along a ray.
uniform bool uHasShapes;
uniform sampler2D uShapeColours;
uniform sampler2D uShapeDepths;
uniform vec2 uShapeSpan;

// The mask boxes' glass, the first uMaskBoxCount of these, laid in this
// order: a later box goes over an earlier one where the two overlap. Corners
// and thicknesses are shares of the volume.
struct MaskBox {
  vec3 low;
  vec3 high;
  vec3 shell;
  vec3 edge;
  vec3 colour;
  vec3 faceShade;
  float alpha;
  float coreAlpha;
  float edgeBoost;
};
const int MASK_BOXES = ${MASK_BOX_COUNT};
uniform MaskBox uMaskBoxes[MASK_BOXES];
uniform int uMaskBoxCount;

const int MAX_STEPS = 4096;
// Farther along than any ray goes.
const float BEYOND = 1.0e9;
// The glass is looked for this much past where it was worked out to start and
// end, in millimetres, so rounding can't lose a sample of it.
const float GLASS_MARGIN = 0.01;
// A ray this covered shows nothing more of what is behind it.
const float OPAQUE = 0.99;
// A sample fainter than this adds nothing.
const float FAINTEST_SHOWN = 0.001;

float valueAt(vec3 place) {
  return textureLod(uVolume, place, 0.0).r;
}

float opacityOf(float value) {
  float entry = (value - uOpacityRange.x) * uOpacityRange.y;
  return textureLod(uOpacities, vec2(entry, 0.5), 0.0).r;
}

vec3 colourOf(float value) {
  float entry = (value - uColourRange.x) * uColourRange.y;
  return textureLod(uColours, vec2(entry, 0.5), 0.0).rgb;
}

// What a sample covers when it stands for uStretch samples in a row.
float stretched(float opacity) {
  return uStretch > 1.0 ? 1.0 - pow(1.0 - opacity, uStretch) : opacity;
}

// Where along the ray it enters and leaves a box.
vec2 crossBox(vec3 start, vec3 low, vec3 high) {
  vec3 toLow = (low - start) * uMmPerRay;
  vec3 toHigh = (high - start) * uMmPerRay;
  vec3 nearest = min(toLow, toHigh);
  vec3 farthest = max(toLow, toHigh);
  return vec2(
    max(max(nearest.x, nearest.y), nearest.z),
    min(min(farthest.x, farthest.y), farthest.z)
  );
}

// A different start for each pixel turns the steps into fine grain.
float grainOf(vec2 pixel) {
  return fract(52.9829189 * fract(dot(pixel, vec2(0.06711056, 0.00583715))));
}

// The colour as the light leaves it: brightest where the values change
// straight towards the light, from either side of a surface. The shine is
// the light's way on after the surface, as vtk.js works it out for a volume,
// so a glossy preset shines at the same angles in either renderer.
vec3 lit(vec3 colour, vec3 place) {
  if (!uShade) return colour;
  vec3 slope = vec3(
    valueAt(place + vec3(uVoxel.x, 0.0, 0.0)) - valueAt(place - vec3(uVoxel.x, 0.0, 0.0)),
    valueAt(place + vec3(0.0, uVoxel.y, 0.0)) - valueAt(place - vec3(0.0, uVoxel.y, 0.0)),
    valueAt(place + vec3(0.0, 0.0, uVoxel.z)) - valueAt(place - vec3(0.0, 0.0, uVoxel.z))
  ) / uVoxelMm;
  float steepness = length(slope);
  if (steepness <= 0.0) return colour * uShading.x;
  vec3 rising = slope / steepness;
  float facing = abs(dot(rising, uLight));
  if (facing <= 0.0) return colour * uShading.x;
  vec3 onward = normalize(-2.0 * facing * rising - uLight);
  float glint = dot(uViewer, onward);
  float shine = glint > 0.0 ? pow(glint, uShading.w) : 0.0;
  return colour * (facing * uShading.y + uShading.x) + vec3(shine * uShading.z);
}

// Where along the ray a mask box's glass is: from x to y, and again from z to
// w, where the ray comes out through the far side. Between the two the box is
// hollow, and has nothing to add to a sample. A box that fills in, or that
// the ray only passes through the shell of, is glass from end to end.
vec4 glassAlong(vec3 start, MaskBox box) {
  vec2 whole = crossBox(start, box.low, box.high);
  if (whole.x >= whole.y) return vec4(BEYOND);
  whole += vec2(-GLASS_MARGIN, GLASS_MARGIN);
  vec3 hollowLow = box.low + box.shell;
  vec3 hollowHigh = box.high - box.shell;
  bool isHollow = box.coreAlpha <= 0.0 && all(lessThan(hollowLow, hollowHigh));
  if (!isHollow) return vec4(whole, vec2(BEYOND));
  vec2 hollow = crossBox(start, hollowLow, hollowHigh);
  hollow += vec2(GLASS_MARGIN, -GLASS_MARGIN);
  if (hollow.x >= hollow.y) return vec4(whole, vec2(BEYOND));
  return vec4(whole.x, hollow.x, hollow.y, whole.y);
}

bool isInGlass(vec4 glass, float along) {
  return (along >= glass.x && along <= glass.y)
    || (along >= glass.z && along <= glass.w);
}

// A sample with a mask box's glass laid over it (lib/maskBox.js has why the
// glass is part of the march). The glass is the part of the box within a
// shell's thickness of a face. Faces are shaded by which way they face, so
// the box reads as a solid, and its twelve edges are lifted towards white.
// Past the top of the opacity slider the inside fills in too.
vec4 withMaskBox(vec4 here, vec3 place, MaskBox box) {
  vec3 fromLow = place - box.low;
  vec3 toHigh = box.high - place;
  if (any(lessThan(fromLow, vec3(0.0))) || any(lessThan(toHigh, vec3(0.0)))) {
    return here;
  }
  vec3 toFace = min(fromLow, toHigh);
  vec3 inShell = step(toFace, box.shell);
  vec3 glass;
  float alpha;
  if (inShell.x + inShell.y + inShell.z < 1.0) {
    if (box.coreAlpha <= 0.0) return here;
    glass = box.colour * 0.7;
    alpha = box.coreAlpha;
  } else {
    float shade = max(
      max(inShell.x * box.faceShade.x, inShell.y * box.faceShade.y),
      inShell.z * box.faceShade.z
    );
    vec3 inEdge = step(toFace, box.edge);
    float edge = clamp(inEdge.x + inEdge.y + inEdge.z - 1.0, 0.0, 1.0);
    glass = clamp(box.colour * shade + vec3(edge * box.edgeBoost), 0.0, 1.0);
    alpha = clamp(box.alpha * (1.0 + edge), 0.0, 1.0);
  }
  float covered = alpha + here.a * (1.0 - alpha);
  if (covered <= 0.0) return here;
  return vec4(
    (glass * alpha + here.rgb * here.a * (1.0 - alpha)) / covered,
    covered
  );
}

// What the ray picks up on its way through the volume from span.x to span.y:
// its colour, and how much of what lies behind it is covered. hasGlass is
// always a plain true or false where this is called, so the compiler leaves
// the glass out of the copy without it.
vec4 march(vec3 start, vec2 span, bool hasGlass) {
  vec4 seen = vec4(0.0);
  float pace = uStepMm * uStretch;
  float grain = fract(grainOf(gl_FragCoord.xy) + uGrainPhase);
  // Samples are counted, and each one's place worked out from its number, so
  // a ray takes the same ones whether it walked to them or jumped.
  float first = span.x + (0.01 + 0.99 * grain) * pace;
  float index = 0.0;
  // Up to here the ray is inside one brick, and whether that one shows
  // something of the volume.
  float brickEnd = first;
  bool brickShows = false;
  // Where each box's glass lies along this ray.
  vec4 glass[MASK_BOXES];
  if (hasGlass) {
    for (int box = 0; box < MASK_BOXES; box += 1) {
      if (box >= uMaskBoxCount) break;
      glass[box] = glassAlong(start, uMaskBoxes[box]);
    }
  }
  // Whether the sample is in some box's glass. The boxes are only asked where
  // that can change: in glass, past the far end of the glass it is in
  // (glassTurn), and out of it, at the next glass the ray comes to. Asking
  // every box at every step made three boxes cost three times the frame.
  bool inGlass = false;
  float glassTurn = -BEYOND;

  for (int count = 0; count < MAX_STEPS; count += 1) {
    float along = first + index * pace;
    if (along >= span.y) break;
    vec3 place = start + along * uRayPerMm;

    if (along >= brickEnd) {
      vec3 brick = clamp(floor(place / uBrick), vec3(0.0), uBrickCount - 1.0);
      vec3 leaving = (brick + step(vec3(0.0), uRayPerMm)) * uBrick;
      vec3 reach = (leaving - place) * uMmPerRay;
      brickEnd = along + min(min(reach.x, reach.y), reach.z);
      brickShows = texelFetch(uOccupied, ivec3(brick), 0).r > 0.0;
    }

    if (hasGlass && (inGlass ? along > glassTurn : along >= glassTurn)) {
      inGlass = false;
      float leaves = -BEYOND;
      float enters = BEYOND;
      for (int box = 0; box < MASK_BOXES; box += 1) {
        if (box >= uMaskBoxCount) break;
        vec4 lies = glass[box];
        if (along >= lies.x && along <= lies.y) {
          inGlass = true;
          leaves = max(leaves, lies.y);
        } else if (along < lies.x) {
          enters = min(enters, lies.x);
        }
        if (along >= lies.z && along <= lies.w) {
          inGlass = true;
          leaves = max(leaves, lies.w);
        } else if (along < lies.z) {
          enters = min(enters, lies.z);
        }
      }
      glassTurn = inGlass ? leaves : enters;
    }
    if (!brickShows && !inGlass) {
      // Jump past the brick, or to the glass inside it, landing on one of
      // this ray's own samples.
      float next = hasGlass ? min(brickEnd, glassTurn) : brickEnd;
      index += max(1.0, ceil((next - along) / pace));
      brickEnd = first + index * pace;
      continue;
    }

    vec4 here = vec4(0.0);
    if (brickShows) {
      float value = valueAt(place);
      float opacity = opacityOf(value);
      if (opacity >= FAINTEST_SHOWN) {
        here = vec4(lit(colourOf(value), place), stretched(opacity));
      }
    }
    if (inGlass) {
      for (int box = 0; box < MASK_BOXES; box += 1) {
        if (box >= uMaskBoxCount) break;
        if (isInGlass(glass[box], along)) {
          here = withMaskBox(here, place, uMaskBoxes[box]);
        }
      }
    }
    if (here.a > 0.0) {
      seen += vec4(here.rgb * here.a, here.a) * (1.0 - seen.a);
      if (seen.a > OPAQUE) {
        seen.a = 1.0;
        break;
      }
    }
    index += 1.0;
  }
  return seen;
}

void main() {
  vec2 picture = vPicture + uPictureShift;
  vec3 start = uRayStart + picture.x * uRayRight + picture.y * uRayUp;
  vec2 span = crossBox(start, uBoxLow, uBoxHigh);
  vec4 seen = vec4(0.0);
  vec3 behind = uBackground;

  if (uHasShapes) {
    ivec2 pixel = ivec2(gl_FragCoord.xy);
    float depth = texelFetch(uShapeDepths, pixel, 0).r;
    if (depth < 1.0) {
      // The ray ends at the shape, which shows through what lies in front.
      span.y = min(span.y, uShapeSpan.x + depth * uShapeSpan.y);
      behind = texelFetch(uShapeColours, pixel, 0).rgb;
    }
  }

  if (uMaximum) {
    if (span.x < span.y) {
      float grain = fract(grainOf(gl_FragCoord.xy) + uGrainPhase);
      float along = span.x + (0.01 + 0.99 * grain) * uStepMm;
      float most = -3.4e38;
      for (int count = 0; count < MAX_STEPS; count += 1) {
        if (along >= span.y) break;
        most = max(most, valueAt(start + along * uRayPerMm));
        along += uStepMm;
      }
      float opacity = opacityOf(most);
      seen = vec4(colourOf(most) * opacity, opacity);
    }
    outColour = vec4(seen.rgb + behind * (1.0 - seen.a), 1.0);
    return;
  }

  if (span.x < span.y) {
    // One march, compiled twice: rays with no glass to cross don't carry what
    // it takes to find it, which would slow every sample by a third.
    if (uMaskBoxCount > 0) seen = march(start, span, true);
    else seen = march(start, span, false);
  }

  outColour = vec4(seen.rgb + behind * (1.0 - seen.a), 1.0);
}
`;

/**
 * The shapes drawn before the volume: a mask box's edges as lines, and a
 * SEG's segments as surfaces. Their positions are patient positions, and the
 * depth they are drawn at is how far along the rays they lie, which is what
 * lets the march stop at them.
 */
export const SHAPE_VERTEX_SHADER = /* glsl */ `#version 300 es
in vec3 aPosition;
in vec3 aNormal;

// Patient position to picture position and depth, a row each.
uniform vec4 uToPicture[3];
// The same shift within the pixel as the rays of this frame take.
uniform vec2 uPictureShift;

out vec3 vNormal;

void main() {
  vec4 at = vec4(aPosition, 1.0);
  gl_Position = vec4(
    dot(uToPicture[0], at) - uPictureShift.x,
    dot(uToPicture[1], at) - uPictureShift.y,
    dot(uToPicture[2], at),
    1.0
  );
  vNormal = aNormal;
}
`;

export const SHAPE_FRAGMENT_SHADER = /* glsl */ `#version 300 es
precision highp float;

in vec3 vNormal;
out vec4 outColour;

uniform vec3 uColour;
// Whether the light shapes it (a surface) or it keeps its colour (a line).
uniform bool uLit;
// Ambient, diffuse, specular and specular power.
uniform vec4 uShading;
// The direction to the viewer. A surface is lit from there, on both sides.
uniform vec3 uViewer;

void main() {
  vec3 colour = uColour;
  if (uLit) {
    float facing = abs(dot(normalize(vNormal), uViewer));
    colour = uColour * (uShading.x + uShading.y * facing)
      + vec3(uShading.z * pow(facing, uShading.w));
  }
  outColour = vec4(colour, 1.0);
}
`;
