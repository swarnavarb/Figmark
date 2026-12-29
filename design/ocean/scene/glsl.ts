/**
 * The treasure scene's shaders. Three kinds of thing in here:
 *
 * - Bakes, drawn once (or, for the caustics, once a frame) into textures:
 *   the materials, the flow map, the light the surface throws.
 * - The one material everything solid wears: triplanar detail, sun and
 *   caustics, the chest's gold and the diver's torch, then water in the way.
 * - The water itself: the far view up to the surface, shafts of light marched
 *   through it, glows, silt, bubbles.
 *
 * Everything ends in grade(), so the two sheets the scene is drawn on (behind
 * the cards and in front of them) come out of the same film stock.
 */

/** Noise that repeats, so the materials tile. */
const TILING_NOISE = /* glsl */ `
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  vec2 hash2(vec2 p) { float n = hash(p); return vec2(n, hash(p + n + 7.1)); }
  float tnoise(vec2 p, float period) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * f * (f * (f * 6. - 15.) + 10.);
    #define AT(o) hash(mod(i + o, period))
    return mix(mix(AT(vec2(0)), AT(vec2(1, 0)), u.x), mix(AT(vec2(0, 1)), AT(vec2(1)), u.x), u.y);
  }
  float tfbm(vec2 uv, float period) {
    float sum = 0., amp = .5;
    for (int i = 0; i < 6; i++) { sum += amp * tnoise(uv * period, period); period *= 2.; amp *= .5; }
    return sum;
  }
  /** Distance to the nearest and second nearest of scattered points. */
  vec2 cells(vec2 uv, float period) {
    vec2 p = uv * period, i = floor(p), f = fract(p), d = vec2(9.);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(x, y), r = o + .15 + .7 * hash2(mod(i + o, period)) - f;
      float q = dot(r, r);
      if (q < d.x) d = vec2(q, d.x); else if (q < d.y) d.y = q;
    }
    return sqrt(d);
  }`;

export const QUAD_VERTEX = /* glsl */ `
  out vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

/**
 * One layer of the material array: height, and from it colour and normal.
 * 0 sand, 1 rock, 2 wood, 3 coral, 4 brain coral, 5 metal, 6 cloth, 7 skin.
 */
export const MATERIAL_BAKE = /* glsl */ `
  in vec2 vUv;
  layout(location = 0) out vec4 outColor;
  uniform int uLayer;
  uniform bool uNormals;
  ${TILING_NOISE}
  float heightOf(vec2 uv) {
    if (uLayer == 0) {
      // Ripples the swell leaves, bent and broken up, with grains on them.
      float bend = tfbm(uv, 3.) * 2.2;
      float r = sin((uv.y * 9. + bend) * 6.2831853);
      float ripple = pow(.5 + .5 * r, 1.5);
      return ripple * (.35 + .5 * tfbm(uv + .3, 4.)) + .22 * tnoise(uv * 256., 256.) + .35 * tfbm(uv, 16.);
    }
    if (uLayer == 1) {
      vec2 c = cells(uv + .02 * tfbm(uv, 8.), 7.);
      float cracks = smoothstep(.0, .10, c.y - c.x + .10 * tfbm(uv, 11.) - .03);
      return .45 * tfbm(uv, 5.) * 1.8 + .10 * cracks + .34 * tfbm(uv, 20.) - .18 * smoothstep(.35, .0, cells(uv, 26.).x);
    }
    if (uLayer == 2) {
      // Grain along u, checks opened by the sea, worm holes.
      float wave = tnoise(vec2(uv.x * 3., uv.y * 12.), 12.) * .09;
      float grain = tnoise(vec2(uv.x * 4., (uv.y + wave) * 64.), 64.) * .6 + tnoise(vec2(uv.x * 8., (uv.y + wave) * 128.), 128.) * .4;
      float checks = smoothstep(.70, .86, tnoise(vec2(uv.x * 5., uv.y * 40. + wave * 30.), 40.));
      float worm = smoothstep(.20, .10, cells(uv, 18.).x) * step(.62, tnoise(uv * 18., 18.));
      return .35 + .45 * grain - .55 * checks - .5 * worm + .15 * tfbm(uv, 8.);
    }
    if (uLayer == 3) {
      vec2 c = cells(uv, 46.);
      float some = .35 + .65 * tnoise(uv * 9., 9.);
      return .3 + (.30 * smoothstep(.42, .05, c.x) - .30 * smoothstep(.15, .05, c.x)) * some + .5 * tfbm(uv, 9.);
    }
    if (uLayer == 4) {
      // Ridges that wander and never cross, as a brain coral's do.
      vec2 w = vec2(tfbm(uv, 4.), tfbm(uv + .37, 4.)) * 1.5;
      float v = sin((uv.x * 7. + w.x * 2.3) * 6.2831853) + sin((uv.y * 7. + w.y * 2.3) * 6.2831853) + sin((uv.x * 5. + uv.y * 5. + w.x * 2.) * 6.2831853);
      float ridge = 1. - smoothstep(.0, .75, abs(v));
      return .75 - .62 * ridge + .10 * tnoise(uv * 128., 128.) + .08 * tfbm(uv, 16.);
    }
    if (uLayer == 5) {
      float dents = tfbm(uv, 5.), pits = smoothstep(.22, .04, cells(uv, 30.).x) * step(.55, tnoise(uv * 30., 30.));
      return .5 + .30 * dents - .30 * pits + .05 * tnoise(uv * 256., 256.);
    }
    if (uLayer == 6) {
      // Neoprene: a fine closed-cell grain under a knit.
      vec2 k = uv * 96. * 6.2831853;
      return .5 + .12 * sin(k.x) * sin(k.y) + .22 * tfbm(uv, 12.) + .1 * tnoise(uv * 200., 200.);
    }
    float bumps = smoothstep(.40, .0, cells(uv, 22.).x);
    return .35 + .4 * bumps + .25 * tfbm(uv, 14.);
  }
  void main() {
    float h = heightOf(vUv);
    if (uNormals) {
      float e = 1. / 512.;
      vec2 g = vec2(heightOf(vUv + vec2(e, 0.)) - h, heightOf(vUv + vec2(0., e)) - h) / e;
      float steep[8] = float[8](.018, .034, .016, .018, .036, .012, .006, .018);
      vec3 n = normalize(vec3(-g * steep[uLayer], 1.));
      outColor = vec4(n.xy * .5 + .5, clamp(.5 + (h - .5) * -.5, 0., 1.), clamp(h * 1.5, 0., 1.));
      return;
    }
    // Colour here is a change to the model's own: half is none.
    float broad = tfbm(vUv + .5, 6.);
    vec3 c = vec3(.40 + .28 * h + .12 * (broad - .5));
    if (uLayer == 0) {
      float grit = tnoise(vUv * 300., 300.);
      c = vec3(.42 + .13 * h) + .16 * (grit - .5) - vec3(.0, .01, .03) * broad;
      c = mix(c, vec3(.70, .66, .62), smoothstep(.955, .99, hash(floor(vUv * 180.))) * .6);
      c *= mix(1., .55, smoothstep(.95, .99, hash(floor(vUv * 140.) + 9.)));
    }
    if (uLayer == 1) c *= mix(vec3(1.05, 1., .92), vec3(.80, .95, 1.), broad);
    if (uLayer == 2) c *= mix(vec3(1.12, 1., .86), vec3(.74, .86, .80), smoothstep(.40, .62, broad));
    if (uLayer == 5) c = mix(vec3(.50, .47, .44), vec3(.15, .27, .23), smoothstep(.42, .62, tfbm(vUv + .21, 7.)) * .85) * (.8 + .4 * h);
    if (uLayer == 6) c = vec3(.47 + .07 * h);
    outColor = vec4(clamp(c, 0., 1.), clamp(h, 0., 1.));
  }`;

/** Where the water is going: a steady drift with eddies in it. In rg, -1 to 1 packed; ba is loose noise. */
export const FLOW_BAKE = /* glsl */ `
  in vec2 vUv;
  layout(location = 0) out vec4 outColor;
  ${TILING_NOISE}
  void main() {
    float e = 1. / 128.;
    #define PSI(o) (tfbm(vUv + o, 3.) * .75 + tfbm(vUv + o + .4, 6.) * .25)
    vec2 curl = vec2(PSI(vec2(0, e)) - PSI(vec2(0, -e)), PSI(vec2(-e, 0)) - PSI(vec2(e, 0))) / (2. * e);
    vec2 flow = clamp(curl * .22 + vec2(.42, .06), -1., 1.);
    outColor = vec4(flow * .5 + .5, tfbm(vUv + .17, 4.), tfbm(vUv + .61, 8.));
  }`;

/** The net of light under moving water, after the well-known tiling one by joltz0r and Dave Hoskins. */
export const CAUSTIC_BAKE = /* glsl */ `
  in vec2 vUv;
  layout(location = 0) out vec4 outColor;
  uniform float uTime;
  void main() {
    const float TAU = 6.2831853;
    float t = uTime * .42 + 23.;
    vec2 p = mod(vUv * TAU, TAU) - 250., i = p;
    float c = 1.;
    for (int n = 0; n < 5; n++) {
      float q = t * (1. - 3.5 / float(n + 1));
      i = p + vec2(cos(q - i.x) + sin(q + i.y), sin(q - i.y) + cos(q + i.x));
      c += 1. / length(vec2(p.x / (sin(i.x + q) / .005), p.y / (cos(i.y + q) / .005)));
    }
    c = 1.17 - pow(c / 5., 1.4);
    float net = pow(abs(c), 8.);
    outColor = vec4(clamp(net, 0., 1.), clamp(net * .25, 0., 1.), 0., 1.);
  }`;

/** What every shader in the water shares. */
export const WATER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSun;
  uniform sampler2D uCaustic;
  uniform sampler2D uFlow;
  uniform vec4 uChest;       // where its light comes from, and how strong
  uniform vec4 uLamp;        // the torch, and how strong
  uniform vec3 uLampWay;
  const float SURFACE = 3.1;
  const vec3 SUNLIGHT = vec3(1.00, .97, .86);
  const vec3 GOLDLIGHT = vec3(1.00, .60, .18);
  const vec3 TORCHLIGHT = vec3(1.00, .94, .80);

  /** The colour water turns to when there is enough of it, looking along v. */
  vec3 deep(vec3 v) {
    float up = clamp(v.y * 2.2 + .42, 0., 1.);
    vec3 c = mix(vec3(.0025, .012, .030), vec3(.004, .030, .058), smoothstep(.0, .55, up));
    c = mix(c, vec3(.007, .046, .074), smoothstep(.45, 1., up));
    float sun = max(dot(normalize(v), normalize(vec3(uSun.x, uSun.y * .55, -.62))), 0.);
    return c + vec3(.016, .075, .090) * pow(sun, 6.);
  }

  /** Water in the way: red goes first, then green, and the sea's own colour comes in. */
  vec3 throughWater(vec3 c, vec3 at, vec3 eye) {
    vec3 way = at - eye;
    float d = max(length(way) - 7.6, 0.);
    vec3 kept = exp(-d * vec3(.42, .185, .150));
    return c * kept + deep(normalize(way)) * (1. - exp(-d * .19));
  }

  /** Light through the surface onto a point, split a little into its colours. */
  vec3 caustic(vec3 at, float soft) {
    vec2 uv = (at.xz - uSun.xz / uSun.y * (at.y - SURFACE)) * .34;
    vec2 drift = (texture(uFlow, uv * .21).rg - .5) * .10;
    uv += drift;
    float r = textureLod(uCaustic, uv, soft).r;
    float g = textureLod(uCaustic, uv + .006, soft).r;
    float b = textureLod(uCaustic, uv + .012, soft).r;
    return vec3(r, g, b);
  }

  float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }

  /**
   * The grade. Shadows are toned to teal and highlights to gold, then a filmic
   * curve (Narkowicz's fit of ACES), a little contrast and colour back, and a
   * grain finer than one step of the screen so the blues do not band.
   */
  vec3 grade(vec3 c) {
    c *= 1.18;
    float l = dot(c, vec3(.2126, .7152, .0722));
    c = mix(c, c * vec3(.86, 1.00, 1.10), 1. - smoothstep(.0, .32, l));
    c = mix(c, c * vec3(1.09, 1.01, .86), smoothstep(.25, 1.0, l));
    c = clamp((c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14), 0., 1.);
    c = pow(c, vec3(1. / 2.2));
    c = mix(c, c * c * (3. - 2. * c), .42);
    c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, .90);
    return clamp(c + (grain(gl_FragCoord.xy) - .5) / 200., 0., 1.);
  }`;

/**
 * Everything solid. Which way a thing moves is chosen by a define:
 * SWAY (weed and fans lean with the flow map), DIVER (the kick), FISH (a wave
 * down each of many), ARMS (tubes bent along curves given each frame).
 */
export const SOLID_VERTEX = /* glsl */ `
  in vec4 tint;
  in vec4 facing;            // normal, and how much it moves
  in float kind;
  uniform float uTime;
  uniform sampler2D uFlow;
  uniform vec4 uMove;
  uniform vec3 uArms[32];
  out vec3 vAt; out vec3 vObj; out vec3 vNormalO; out vec3 vNormalW; out vec4 vTint; out float vSun;
  flat out int vKind;
  mat2 turn(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
  void main() {
    vec3 p = position, n = facing.xyz;
    float sway = facing.w;
    vKind = int(mod(kind + .5, 256.));
    vSun = floor((kind + .5) / 256.) / 255.;
    vTint = tint;
    vObj = p;
    #ifdef DIVER
      // Hip, knee, ankle: each follows the last a little late, and the blade later still.
      float side = p.z > 0. ? 0. : 3.14159, beat = uMove.x + side, big = uMove.y;
      float hip = smoothstep(.04, .22, p.x), knee = smoothstep(.42, .60, p.x), foot = smoothstep(.92, 1.10, p.x), blade = smoothstep(1.10, 1.62, p.x);
      float a = hip * big * .26 * sin(beat);
      vec2 q = p.xy;
      float bendB = blade * big * .55 * sin(beat - 2.1), bendF = foot * big * .40 * sin(beat - 1.5), bendK = knee * big * (.22 - .30 * sin(beat - .85));
      q = vec2(1.10, -.02) + turn(bendB) * (q - vec2(1.10, -.02)); n.xy = turn(bendB) * n.xy;
      q = vec2(.96, -.02) + turn(bendF) * (q - vec2(.96, -.02)); n.xy = turn(bendF) * n.xy;
      q = vec2(.50, -.045) + turn(bendK) * (q - vec2(.50, -.045)); n.xy = turn(bendK) * n.xy;
      q = vec2(.08, -.02) + turn(a) * (q - vec2(.08, -.02)); n.xy = turn(a) * n.xy;
      p.xy = q;
    #endif
    #ifdef ARMS
      // position: which arm, how far along it, and where round it.
      int k = int(p.x + .5) * 4;
      float t = p.y, u = 1. - t;
      vec3 a = uArms[k], b = uArms[k + 1], c = uArms[k + 2], d = uArms[k + 3];
      vec3 mid = u * u * u * a + 3. * u * u * t * b + 3. * u * t * t * c + t * t * t * d;
      vec3 along = normalize(3. * u * u * (b - a) + 6. * u * t * (c - b) + 3. * t * t * (d - c));
      vec3 out1 = normalize(cross(along, normalize(vec3(.31, .42, .85))));
      vec3 out2 = cross(along, out1);
      float thick = mix(.027, .0045, pow(t, .8));
      n = out1 * cos(p.z) + out2 * sin(p.z);
      // Suckers: two rows of small cups on the underside.
      float under = smoothstep(.55, .95, cos(p.z - 2.2));
      thick *= 1. + .16 * under * sin(t * 95.);
      vTint.rgb = mix(vTint.rgb, vec3(.98, .84, .74), under * .8);
      p = mid + n * thick;
      vObj = vec3(p.z * .02, t * .5, float(k));
    #endif
    #ifdef FISH
      float w = instanceMatrix[3].x * 7. + instanceMatrix[3].z * 11. + float(gl_InstanceID) * 1.7;
      float amount = sway * sway * .13 + .012, wag = uTime * uMove.x + w - p.x * 5.5;
      float bend = cos(wag) * 5.5 * amount;
      p.z += sin(wag) * amount;
      n = normalize(vec3(n.x + n.z * bend * .8, n.y, n.z));
      mat4 place = modelMatrix * instanceMatrix;
    #else
      mat4 place = modelMatrix;
    #endif
    vNormalO = n;
    vec4 at = place * vec4(p, 1.);
    #ifdef SWAY
      vec2 flow = textureLod(uFlow, at.xz * .045 + vec2(uTime * .012, 0.), 0.).rg * 2. - 1.;
      float gust = sin(uTime * .85 + at.x * .9 + at.z * .6) * .6 + sin(uTime * 1.7 + at.x * 2.3) * .22;
      at.xz += (flow * .16 + vec2(gust * .16, gust * .05)) * sway;
      at.y -= abs(gust) * .035 * sway;
    #endif
    vAt = at.xyz;
    vNormalW = normalize(mat3(place) * n);
    gl_Position = projectionMatrix * viewMatrix * at;
  }`;

export const SOLID_FRAGMENT = /* glsl */ `
  precision highp sampler2DArray;
  ${WATER}
  uniform sampler2DArray uSkin;      // colour change and height
  uniform sampler2DArray uBump;      // normal, roughness, hollows
  uniform float uScale;              // an object's size, so its grain is the size of the world's
  uniform float uOpen;               // light finding its way inside the chest
  in vec3 vAt; in vec3 vObj; in vec3 vNormalO; in vec3 vNormalW; in vec4 vTint; in float vSun;
  flat in int vKind;
  layout(location = 0) out vec4 outColor;

  //                          sand  rock  wood  coral brain metal cloth gloss glass skin
  const int   LAYER[10] = int[10](0, 1, 2, 3, 4, 5, 6, 6, 5, 7);
  const float DENSE[10] = float[10](.62, .95, 1.5, 2.6, 2.1, 2.2, 2.8, 1.2, 1., 3.2);
  const float ROUGH[10] = float[10](.88, .86, .72, .78, .74, .42, .82, .30, .06, .48);
  const float SHINE[10] = float[10](.03, .03, .04, .04, .04, .9, .04, .05, .30, .05);
  const float BLEED[10] = float[10](0., 0., 0., .45, .15, 0., 0., .08, .2, .55);
  const float BUMPY[10] = float[10](1., 1.1, 1.2, .7, 1.1, .8, .7, .08, 0., .8);

  /** LOD 0 where a thing is close enough to show it: the sharpest mip, not the one distance would pick. */
  vec4 skin(sampler2DArray map, vec2 uv, float layer) {
    #ifdef HERO
      return textureLod(map, vec3(uv, layer), 0.);
    #else
      return texture(map, vec3(uv, layer), -.6);
    #endif
  }

  void main() {
    int kind = vKind;
    float layer = float(LAYER[kind]);
    vec3 no = normalize(vNormalO), p = vObj * uScale * DENSE[kind];

    // Triplanar: the material laid on from three sides and mixed by which way the surface faces,
    // so nothing needs unwrapping and nothing stretches.
    vec3 w = pow(abs(no), vec3(5.));
    w /= w.x + w.y + w.z;
    vec4 cx = skin(uSkin, p.zy, layer), cy = skin(uSkin, p.xz, layer), cz = skin(uSkin, p.xy, layer);
    // By height too, so stone shows through sand at the seams instead of a blur of both.
    w = max(w + vec3(cx.a, cy.a, cz.a) * .35 - .30, 0.) + 1e-4;
    w /= w.x + w.y + w.z;
    vec4 c = cx * w.x + cy * w.y + cz * w.z;
    vec4 bx = skin(uBump, p.zy, layer), by = skin(uBump, p.xz, layer), bz = skin(uBump, p.xy, layer);
    vec2 tx = (bx.xy * 2. - 1.) * BUMPY[kind], ty = (by.xy * 2. - 1.) * BUMPY[kind], tz = (bz.xy * 2. - 1.) * BUMPY[kind];
    vec3 bent = normalize(vec3(0., tx.y, tx.x) * w.x + vec3(ty.x, 0., ty.y) * w.y + vec3(tz.x, tz.y, 0.) * w.z + no);
    vec3 n = normalize(vNormalW + (bent - no));
    float hollow = mix(1., bx.w * w.x + by.w * w.y + bz.w * w.z, .55);
    float rough = clamp(ROUGH[kind] + ((bx.z * w.x + by.z * w.y + bz.z * w.z) - .5) * .35, .05, 1.);

    vec3 base = pow(vTint.rgb, vec3(2.2)) * c.rgb * 2.;
    vec3 v = normalize(cameraPosition - vAt);
    if (dot(n, v) < 0. && (kind == 9 || kind == 3)) n = -n;
    float ao = vTint.a * hollow;

    #ifdef BED
      // The flow map at work: silt carried over the bed. Two copies of the same
      // drift, half a cycle apart, each faded out before it stretches too far.
      vec2 at = vAt.xz * .30;
      vec2 flow = texture(uFlow, vAt.xz * .055).rg * 2. - 1.;
      float a = fract(uTime * .11), b = fract(uTime * .11 + .5);
      float veil = mix(texture(uFlow, at - flow * a * .55).b, texture(uFlow, at - flow * b * .55 + .37).b, abs(a * 2. - 1.));
      float fine = mix(texture(uFlow, at * 3.1 - flow * a * 1.5).a, texture(uFlow, at * 3.1 - flow * b * 1.5 + .2).a, abs(a * 2. - 1.));
      float silt = smoothstep(.46, .74, veil * .7 + fine * .4);
      base = mix(base, vec3(.62, .52, .37), silt * .34);
      n = normalize(mix(n, vec3(0., 1., 0.), silt * .4));
    #endif

    // The sun, broken up by the surface. Farther things blur it.
    float far = clamp((length(cameraPosition - vAt) - 8.) * .35, 0., 3.);
    vec3 net = caustic(vAt, far);
    float depth = SURFACE - vAt.y;
    vec3 sun = SUNLIGHT * exp(-depth * vec3(.20, .070, .055)) * (.16 + 2.5 * net) * mix(.12, 1., vSun);
    float bleed = BLEED[kind];
    float face = dot(n, uSun);
    float lit = mix(max(face, 0.), clamp((face + .6) / 1.6, 0., 1.), bleed);
    vec3 light = sun * lit * 1.5;
    light += base * sun * bleed * max(dot(-v, uSun) * .5 + .5, 0.) * .8;
    // Everything the water scatters: bright from above, sand-coloured from below.
    light += mix(vec3(.018, .030, .032), vec3(.040, .125, .175), n.y * .5 + .5) * ao;
    // And a little from where the reader is, or everything turned this way would be a silhouette.
    light += vec3(.050, .092, .105) * max(n.z, 0.) * ao;

    // Two lamps of its own down here.
    vec3 h, sheen = vec3(0.);
    vec3 f0 = mix(vec3(SHINE[kind]), base, step(.5, SHINE[kind]));
    float a2 = rough * rough; a2 *= a2;
    #define GLINT(l) (h = normalize(l + v), a2 / (3.14 * pow(pow(max(dot(n, h), 0.), 2.) * (a2 - 1.) + 1., 2.) + 1e-4) * (f0 + (1. - f0) * pow(1. - max(dot(h, v), 0.), 5.)) * .25)
    sheen += min(GLINT(uSun), vec3(9.)) * sun * max(face, 0.) * 1.3;
    vec3 toGold = uChest.xyz - vAt;
    float dg = length(toGold);
    toGold /= dg;
    float gold = uChest.w / (1. + dg * dg * 5.5);
    #ifdef INSIDE
      gold = uOpen * .62 * (.45 + .55 * ao);
      toGold = normalize(vec3(-.2, .9, .5));
    #endif
    float goldLit = clamp((dot(n, toGold) + .25) / 1.25, 0., 1.);
    light += GOLDLIGHT * gold * goldLit * 2.3 * mix(.5, 1., ao);
    sheen += min(GLINT(toGold), vec3(9.)) * GOLDLIGHT * gold * goldLit * 3.4;
    vec3 toLamp = uLamp.xyz - vAt;
    float dl = length(toLamp);
    toLamp /= dl;
    float beam = smoothstep(.90, .985, dot(-toLamp, uLampWay)) * uLamp.w / (1. + dl * dl * .9);
    #ifdef DIVER
      beam = 0.;
    #endif
    light += TORCHLIGHT * beam * max(dot(n, toLamp), 0.) * 3.6;
    sheen += min(GLINT(toLamp), vec3(9.)) * TORCHLIGHT * beam * 3.;

    float edge = pow(1. - max(dot(n, v), 0.), 4.);
    float metal = step(.5, SHINE[kind]);
    vec3 sky = mix(vec3(.008, .025, .035), vec3(.10, .28, .34), smoothstep(-.3, .9, reflect(-v, n).y)) + GOLDLIGHT * gold * .5;
    vec3 col = base * light * (1. - metal * .85) + sheen + sky * (f0 + (1. - f0) * edge * (1. - rough)) * ao * (1. + metal);
    if (kind == 8) col += vec3(.10, .20, .22) * edge;
    #ifdef DIVER
      // The torch's own lens.
      if (kind == 8 && vTint.r > .95) col = TORCHLIGHT * (.3 + uLamp.w * 7.);
    #endif
    outColor = vec4(grade(throughWater(col, vAt, cameraPosition)), 1.);
  }`;

/** Behind it all: water going off to blue, and overhead the surface from underneath. */
export const FAR_FRAGMENT = /* glsl */ `
  in vec2 vUv;
  layout(location = 0) out vec4 outColor;
  ${WATER}
  uniform vec4 uView;        // half width, top, bottom, and how far the frame is from the eye
  void main() {
    vec3 v = normalize(vec3(mix(-uView.x, uView.x, vUv.x), mix(uView.z, uView.y, vUv.y), -uView.w));
    vec3 c = deep(v);
    if (v.y > .02) {
      float d = (SURFACE - cameraPosition.y) / v.y;
      vec2 at = cameraPosition.xz + v.xz * d;
      vec2 flow = texture(uFlow, at * .03).rg - .5;
      vec2 s1 = texture(uFlow, at * .16 + vec2(uTime * .021, uTime * .034) + flow * .3).ba, s2 = texture(uFlow, at * .37 - vec2(uTime * .036, uTime * .015)).ab;
      vec2 slope = (s1 + s2 * .6 - .8) * 1.5;
      vec3 n = normalize(vec3(slope.x, -1., slope.y));
      vec3 through = refract(v, n, 1.33);
      // Straight up you see out; at a slant the surface is a mirror of the deep.
      float window = dot(through, through) < .01 ? 0. : clamp(1. - pow(1. - max(dot(-n, v) * -1., 0.), 3.), 0., 1.);
      float glitter = textureLod(uCaustic, at * .30 + slope * .20, 1.).r;
      float blaze = pow(max(dot(normalize(reflect(v, n) * vec3(1., -1., 1.)), uSun), 0.), 7.);
      vec3 above = mix(deep(reflect(v, n)) * 1.3, vec3(.010, .052, .076), window * .55);
      above += vec3(.12, .25, .28) * (glitter * .30 + blaze * .30);
      float fade = exp(-max(d - 9., 0.) * .105);
      c = mix(c, above, fade * .85);
    }
    outColor = vec4(grade(c), 1.);
  }`;

/**
 * Shafts of sun, marched: twenty steps along each line of sight, asking at
 * each whether the surface is throwing light through that point. Drawn small
 * and laid over soft.
 */
export const SHAFT_FRAGMENT = /* glsl */ `
  in vec2 vUv;
  layout(location = 0) out vec4 outColor;
  ${WATER}
  uniform vec4 uView;
  void main() {
    vec3 v = normalize(vec3(mix(-uView.x, uView.x, vUv.x), mix(uView.z, uView.y, vUv.y), -uView.w));
    float sum = 0.;
    const int STEPS = 20;
    float go = 5.0, stride = .62;
    go += stride * grain(gl_FragCoord.xy);
    for (int i = 0; i < STEPS; i++) {
      vec3 at = cameraPosition + v * go;
      float d = SURFACE - at.y;
      if (at.y > -2.3) {
        vec2 uv = (at.xz + uSun.xz / uSun.y * d) * .085 + vec2(uTime * .004, 0.);
        float open = textureLod(uCaustic, uv, 2.2).r;
        sum += smoothstep(.10, .62, open) * exp(-max(d, 0.) * .34) * exp(-max(go - 8., 0.) * .10);
      }
      go += stride;
    }
    float toward = pow(max(dot(v, normalize(vec3(uSun.x * .7, .45, -.8))), 0.), 3.);
    outColor = vec4(vec3(.62, .93, .95) * sum * .13 * (.25 + toward), 1.);
  }`;

export const SHAFT_LAY = /* glsl */ `
  in vec2 vUv;
  layout(location = 0) out vec4 outColor;
  uniform sampler2D uShafts;
  void main() {
    vec2 e = 1.2 / vec2(textureSize(uShafts, 0));
    vec3 c = texture(uShafts, vUv).rgb * .4;
    c += (texture(uShafts, vUv + vec2(e.x, e.y)).rgb + texture(uShafts, vUv + vec2(-e.x, e.y)).rgb + texture(uShafts, vUv - vec2(e.x, e.y)).rgb + texture(uShafts, vUv + vec2(e.x, -e.y)).rgb) * .15;
    outColor = vec4(c, 0.);
  }`;

/** A flat card in the world that faces the reader: light hanging in the water, silt. */
export const CARD_VERTEX = /* glsl */ `
  uniform vec4 uPlace;       // middle, and half its size
  out vec2 vUv; out vec3 vAt;
  void main() {
    vUv = position.xy;
    vAt = uPlace.xyz + vec3(position.xy * uPlace.w, 0.);
    gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.);
  }`;

/** Light as something in the water rather than on things: it must lay over the page, so its alpha is its brightness. */
const GLOW_OUT = /* glsl */ `
  void lay(vec3 c) {
    c = 1. - exp(-c);
    c += (grain(gl_FragCoord.xy) - .5) / 220. * step(.004, c.r);
    c = max(c, 0.);
    outColor = vec4(c, max(c.r, max(c.g, c.b)));
  }`;

/** The gold's own light: how much of it the water between here and the eye scatters, in shafts between the coins. */
export const GOLD_FRAGMENT = /* glsl */ `
  in vec2 vUv; in vec3 vAt;
  layout(location = 0) out vec4 outColor;
  ${WATER}
  ${GLOW_OUT}
  void main() {
    if (uChest.w < .004) discard;
    vec3 v = normalize(vAt - cameraPosition), q = cameraPosition - uChest.xyz;
    // The exact sum of a point's light along a line through fog.
    float b = dot(v, q), c = dot(q, q), s = 1. / sqrt(max(c - b * b, .035));
    float haze = s * (atan((14. + b) * s) - atan(b * s));
    vec2 d = vAt.xy - uChest.xy;
    float r = length(d), a = atan(d.x, d.y);
    float slow = uTime * .05;
    float ray = texture(uFlow, vec2(a * .34 + slow, slow * .7)).b * .62 + texture(uFlow, vec2(a * .95 - slow * 1.6, .4 + slow)).a * .5;
    ray = smoothstep(.40, .78, ray) * smoothstep(1.75, .2, abs(a)) * exp(-r * 1.5);
    float mist = .62 + .6 * texture(uFlow, vAt.xy * .22 - vec2(uTime * .012, uTime * .02)).b;
    float g = (haze * .026 * mist * exp(-r * .8) + ray * .50) * uChest.w;
    g *= smoothstep(1., .72, length(vUv));
    lay(GOLDLIGHT * vec3(1., 1.08, 1.1) * g);
  }`;

/** The torch's cone, marched through drifting murk. */
export const BEAM_FRAGMENT = /* glsl */ `
  in vec2 vUv; in vec3 vAt;
  layout(location = 0) out vec4 outColor;
  ${WATER}
  ${GLOW_OUT}
  void main() {
    if (uLamp.w < .004) discard;
    vec3 v = normalize(vAt - cameraPosition);
    float near = dot(uLamp.xyz - cameraPosition, v), sum = 0.;
    const int STEPS = 22;
    for (int i = 0; i < STEPS; i++) {
      float go = near + ((float(i) + grain(gl_FragCoord.xy)) / float(STEPS) - .5) * .9;
      vec3 d = cameraPosition + v * go - uLamp.xyz;
      float l = length(d), k = dot(d / max(l, 1e-4), uLampWay);
      float murk = .45 + 1.1 * texture(uFlow, (d.xy + d.z * .6) * .42 + vec2(uTime * .02, -uTime * .013)).b;
      sum += (smoothstep(.945, .995, k) * 1. + smoothstep(.75, 1., k) * .10) * murk / (.05 + l * l * 2.6) * exp(-l * .8);
    }
    sum = sum / float(STEPS) * .62 * smoothstep(1., .6, length(vUv));
    lay(TORCHLIGHT * sum * uLamp.w);
  }`;

/** Specks, bubbles, silt and glints: points, each drawn by what it is. */
export const POINT_VERTEX = /* glsl */ `
  in vec4 seed;              // where it starts, 0-1, and its size
  uniform float uTime; uniform float uPixels; uniform sampler2D uFlow; uniform vec4 uView;
  uniform vec4 uAt[UP_TO];   // for the ones that are placed each frame: where, and size
  uniform float uSee[UP_TO];
  out float vSee; out float vWarm; flat out float vSeed;
  uniform vec4 uChest; uniform vec4 uLamp; uniform vec3 uLampWay;
  void main() {
    vSeed = seed.x;
    #ifdef SNOW
      vec3 span = vec3(uView.x * 3.4, 5.6, 7.);
      vec3 p = seed.xyz * span;
      vec2 flow = textureLod(uFlow, p.xy * .07 + uTime * .004, 0.).rg * 2. - 1.;
      p += vec3(uTime * .055 + flow.x * .55, -uTime * .028 * (.6 + seed.w) + flow.y * .5, flow.y * .3);
      p = mod(p, span) - vec3(span.x * .5, 2.6, DEEP);
      float size = .010 + .016 * seed.w * seed.w;
      vSee = .55 * (.5 + .5 * sin(uTime * (.5 + seed.x) + seed.y * 40.));
    #else
      vec3 p = uAt[gl_VertexID].xyz;
      float size = uAt[gl_VertexID].w;
      vSee = uSee[gl_VertexID];
    #endif
    vec3 toLamp = p - uLamp.xyz; float l = length(toLamp);
    float dg = distance(p, uChest.xyz);
    vWarm = uChest.w * .9 / (1. + dg * dg * 4.) + smoothstep(.93, .99, dot(toLamp / max(l, .001), uLampWay)) * uLamp.w * 2. / (1. + l * l);
    vec4 at = viewMatrix * vec4(p, 1.);
    gl_Position = projectionMatrix * at;
    gl_PointSize = max(size * uPixels * 9. / -at.z, 1.5);
  }`;

export const POINT_FRAGMENT = /* glsl */ `
  in float vSee; in float vWarm; flat in float vSeed;
  layout(location = 0) out vec4 outColor;
  uniform float uTime; uniform sampler2D uFlow; uniform vec4 uChest;
  void main() {
    vec2 p = gl_PointCoord * 2. - 1.;
    float r = length(p);
    if (r > 1. || vSee < .004) discard;
    #ifdef SNOW
      float a = pow(1. - r, 1.6) * vSee;
      vec3 c = mix(vec3(.62, .80, .82), vec3(1., .80, .42), clamp(vWarm, 0., 1.)) * (1. + vWarm * 2.);
      a = clamp(a * (.65 + vWarm * 2.), 0., 1.);
      outColor = vec4(min(c, 1.) * a, a);
    #elif defined(SILT)
      vec2 q = p * .16 + vSeed * 3.;
      float puff = texture(uFlow, q + uTime * .008).b * .7 + texture(uFlow, q * 2.3 - uTime * .011).a * .5;
      float a = smoothstep(1., .15, r + (.62 - puff) * 1.1) * vSee;
      vec3 c = mix(vec3(.27, .31, .27), vec3(.85, .60, .28), clamp(uChest.w * .55, 0., 1.));
      outColor = vec4(c * a, a);
    #elif defined(GLINT)
      float star = exp(-abs(p.x) * 16.) * exp(-abs(p.y) * 2.6) + exp(-abs(p.y) * 16.) * exp(-abs(p.x) * 2.6) + exp(-r * r * 26.);
      vec3 c = vec3(1., .86, .52) * star * vSee;
      c = 1. - exp(-c * .9);
      outColor = vec4(c, max(c.r, c.b)) * smoothstep(1., .7, r);
    #else
      // A bubble is a little lens: dark where it bends the light away, a bright rim, the window it came from.
      float z = sqrt(max(1. - r * r, 0.));
      vec3 n = vec3(p.x, -p.y, z);
      float rim = pow(1. - z, 2.2);
      float window = smoothstep(.90, .985, dot(n, normalize(vec3(-.42, .66, .62))));
      float under = smoothstep(.72, 1., dot(n, normalize(vec3(.35, -.75, .5)))) * .35;
      vec3 c = vec3(.55, .82, .86) * (rim * 1.1 + under) + vec3(1.) * window + vec3(1., .7, .3) * vWarm * rim;
      float a = clamp(rim * .85 + window + under + .07, 0., 1.) * vSee * smoothstep(1., .93, r);
      outColor = vec4(min(c, 1.) * a, a);
    #endif
  }`;
