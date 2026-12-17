// GLSL 3.00 ray marcher for up to three 8-bit channels. The box mesh is a unit
// cube (−0.5…0.5); texture space is that plus 0.5. Marching happens in "box
// space" (texture × uSize, world units, longest side 1) so samples are evenly
// spaced in true µm proportions. Windowing, gamma and the opacity ramp mirror
// transfer.ts.

export const volumeVertex = /* glsl */ `
out vec3 vLocal;
void main() {
  vLocal = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const volumeFragment = /* glsl */ `
precision highp float;
precision highp sampler3D;

in vec3 vLocal;
out vec4 outColor;

uniform sampler3D uVol0;
uniform sampler3D uVol1;
uniform sampler3D uVol2;
uniform int uCount;
uniform vec3 uColor[3];
uniform vec3 uWin[3];     // lo, hi, gamma
uniform int uMode;        // 0 maximum intensity, 1 translucent
uniform vec3 uCam;        // camera in the box's local space (−0.5…0.5)
uniform vec3 uSize;       // box size in world units
uniform float uSteps;     // samples across the longest side
uniform vec2 uClip;       // texture-depth range kept
uniform float uDensity;

float win(float v, vec3 w) {
  return pow(clamp((v - w.x) / (w.y - w.x), 0.0, 1.0), w.z);
}

vec3 sampleAll(vec3 t) {
  return vec3(
    texture(uVol0, t).r,
    uCount > 1 ? texture(uVol1, t).r : 0.0,
    uCount > 2 ? texture(uVol2, t).r : 0.0
  );
}

vec2 hitBox(vec3 o, vec3 d, vec3 lo, vec3 hi) {
  vec3 inv = 1.0 / d;
  vec3 a = (lo - o) * inv;
  vec3 b = (hi - o) * inv;
  vec3 tmin = min(a, b);
  vec3 tmax = max(a, b);
  return vec2(max(max(tmin.x, tmin.y), tmin.z), min(min(tmax.x, tmax.y), tmax.z));
}

void main() {
  vec3 origin = (uCam + 0.5) * uSize;
  vec3 dir = normalize((vLocal + 0.5) * uSize - origin);
  vec3 lo = vec3(0.0, 0.0, uClip.x * uSize.z);
  vec3 hi = vec3(uSize.xy, uClip.y * uSize.z);
  vec2 span = hitBox(origin, dir, lo, hi);
  span.x = max(span.x, 0.0);
  if (span.y <= span.x) discard;

  float dt = 1.0 / uSteps;
  // interleaved gradient noise: a per-pixel start offset that hides banding
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float t = span.x + jitter * dt;
  vec3 toTex = 1.0 / uSize;

  if (uMode == 0) {
    vec3 peak = vec3(0.0);
    for (int i = 0; i < 4096; i++) {
      if (t > span.y) break;
      peak = max(peak, sampleAll((origin + dir * t) * toTex));
      t += dt;
    }
    vec3 rgb = uColor[0] * win(peak.x, uWin[0]);
    if (uCount > 1) rgb += uColor[1] * win(peak.y, uWin[1]);
    if (uCount > 2) rgb += uColor[2] * win(peak.z, uWin[2]);
    outColor = vec4(min(rgb, vec3(1.0)), 1.0);
    return;
  }

  // translucent: front-to-back compositing, opacity corrected to a 1/256 reference step
  float stepRatio = dt * 256.0;
  vec3 acc = vec3(0.0);
  float alpha = 0.0;
  for (int i = 0; i < 4096; i++) {
    if (t > span.y || alpha > 0.985) break;
    vec3 v = sampleAll((origin + dir * t) * toTex);
    vec3 b = vec3(win(v.x, uWin[0]), uCount > 1 ? win(v.y, uWin[1]) : 0.0, uCount > 2 ? win(v.z, uWin[2]) : 0.0);
    vec3 a = clamp(b * b * (3.0 - 2.0 * b) * uDensity, 0.0, 0.9999);
    float total = a.x + a.y + a.z;
    if (total > 1e-4) {
      float a0 = 1.0 - (1.0 - a.x) * (1.0 - a.y) * (1.0 - a.z);
      float as = 1.0 - pow(1.0 - a0, stepRatio);
      vec3 col = (uColor[0] * a.x + uColor[1] * a.y + uColor[2] * a.z) / total;
      // brighter cores glow a little more than their rim
      col *= 0.55 + 0.45 * max(b.x, max(b.y, b.z));
      acc += (1.0 - alpha) * as * col;
      alpha += (1.0 - alpha) * as;
    }
    t += dt;
  }
  outColor = vec4(min(acc, vec3(1.0)), 1.0);
}
`;

/** A rim-lit shell: silhouettes glow, faces turned to the viewer stay clear. */
export const outlineVertex = /* glsl */ `
#include <clipping_planes_pars_vertex>
out vec3 vNormal;
out vec3 vView;
out vec3 vInk;
void main() {
  #include <begin_vertex>
  #include <project_vertex>
  #include <clipping_planes_vertex>
  vNormal = normalize(normalMatrix * normal);
  vView = normalize(-mvPosition.xyz);
  // counted objects: each vertex's own ink (linear RGB); else none, and the one ink is drawn
  #ifdef USE_COLOR
  vInk = color;
  #else
  vInk = vec3(-1.0);
  #endif
}
`;

export const outlineFragment = /* glsl */ `
#include <clipping_planes_pars_fragment>
in vec3 vNormal;
in vec3 vView;
in vec3 vInk;
out vec4 outColor;
uniform vec3 uColor;
uniform float uOpacity;
void main() {
  #include <clipping_planes_fragment>
  float facing = abs(dot(normalize(vNormal), normalize(vView)));
  float rim = pow(1.0 - facing, 2.2);
  // a vertex ink arrives linear and is drawn as its hex, as uColor is (the outline skips colour conversion)
  vec3 ink = vInk.x < 0.0 ? uColor : mix(vInk * 12.92, 1.055 * pow(vInk, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, vInk));
  outColor = vec4(ink, clamp(rim * 1.25 + 0.04, 0.0, 1.0) * uOpacity);
}
`;
