import {
  AddEquation, BufferAttribute, BufferGeometry, CustomBlending, FrontSide, DoubleSide, DynamicDrawUsage, GLSL3, Group, HalfFloatType,
  InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, NoBlending, OneFactor, OneMinusSrcAlphaFactor, PerspectiveCamera, PlaneGeometry,
  Points, Quaternion, RepeatWrapping, Scene, ShaderMaterial, SphereGeometry, Vector3, Vector4, WebGLArrayRenderTarget, WebGLRenderTarget,
  type IUniform, type WebGLRenderer,
} from 'three';
import * as glsl from './glsl';
import { ARMS, armShape, bendArms } from './keeper';
import type { Models } from './models';
import { CHEST, DIVER_SIZE, LOOP, MOUTH, pose, type Pose } from './tale';

/** How far the eye is from where the diver swims, and where the bottom of the frame falls. One unit is 100 CSS pixels there. */
const EYE = 9, FLOOR = -2.45, UNIT = 100;
/** Everything at once, the sea with nobody swimming in it, or only who swims in front of the cards. */
export type Part = 'all' | 'sea' | 'diver';
const SUN = new Vector3(-0.42, 0.86, 0.30).normalize();
const LAYERS = 8, GRAIN = 512;
/** Small for an octopus, but it has to be seen. */
const KEEPER_SIZE = 1.42;
/** The cards end about here. The fish in front keep below it, off the titles and prices. */
const UNDER_CARDS = -1.16;
const NEAR_FISH = 9, FAR_FISH = 20, BUBBLES = 34, SILT = 12;

/**
 * Everything in the water, and the light in it. The scene is two sheets, for
 * the cards sit in the middle of it: `back` is the sea, the bed, the wreck and
 * the reef; `front` is the chest and whoever comes to it, on nothing.
 */
export function buildWorld(renderer: WebGLRenderer, models: Models) {
  const back = new Scene(), front = new Scene();
  const camera = new PerspectiveCamera();
  camera.position.set(0, 0, EYE);
  camera.updateMatrixWorld();
  const throwAway: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(thing: T): T => { throwAway.push(thing); return thing; };

  /* ---- bakes ---- */
  const quad = new Mesh(keep(new PlaneGeometry(2, 2)));
  quad.frustumCulled = false;
  const alone = new Scene();
  alone.add(quad);
  const shader = (fragmentShader: string, uniforms: Record<string, IUniform> = {}, vertexShader = glsl.QUAD_VERTEX) => keep(new ShaderMaterial({
    glslVersion: GLSL3, vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: NoBlending,
  }));
  const bake = (material: ShaderMaterial, target: WebGLRenderTarget | null, layer = 0) => {
    quad.material = material;
    renderer.setRenderTarget(target, layer);
    renderer.render(alone, camera);
    renderer.setRenderTarget(null);
  };
  const tiled = { wrapS: RepeatWrapping, wrapT: RepeatWrapping, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true, depthBuffer: false } as const;
  const sharp = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const skins = keep(new WebGLArrayRenderTarget(GRAIN, GRAIN, LAYERS, { ...tiled, anisotropy: sharp }));
  const bumps = keep(new WebGLArrayRenderTarget(GRAIN, GRAIN, LAYERS, { ...tiled, anisotropy: sharp }));
  const layerBake = shader(glsl.MATERIAL_BAKE, { uLayer: { value: 0 }, uNormals: { value: false } });
  for (let layer = 0; layer < LAYERS; layer += 1) {
    layerBake.uniforms.uLayer!.value = layer;
    layerBake.uniforms.uNormals!.value = false;
    bake(layerBake, skins, layer);
    layerBake.uniforms.uNormals!.value = true;
    bake(layerBake, bumps, layer);
  }
  const flow = keep(new WebGLRenderTarget(256, 256, tiled));
  bake(shader(glsl.FLOW_BAKE), flow);
  const net = keep(new WebGLRenderTarget(256, 256, tiled));
  const shafts = keep(new WebGLRenderTarget(8, 8, { depthBuffer: false, type: HalfFloatType }));

  /* ---- what the shaders share ---- */
  const shared = {
    uTime: { value: 0 }, uSun: { value: SUN }, uCaustic: { value: net.texture }, uFlow: { value: flow.texture },
    uChest: { value: new Vector4(MOUTH.x, MOUTH.y + 0.02, MOUTH.z + 0.05, 0) },
    uLamp: { value: new Vector4() }, uLampWay: { value: new Vector3(0, -1, 0) },
    uSkin: { value: skins.texture }, uBump: { value: bumps.texture },
    uView: { value: new Vector4(2, 2, FLOOR, EYE) }, uPixels: { value: UNIT },
    uMove: { value: new Vector4() }, uArms: { value: Array.from({ length: ARMS * 4 }, () => new Vector3()) },
    uShafts: { value: shafts.texture }, uOpen: { value: 0 },
  };
  const netBake = shader(glsl.CAUSTIC_BAKE, { uTime: shared.uTime });
  const shaftBake = shader(glsl.SHAFT_FRAGMENT, shared);

  const solid = (defines: string[], size = 1, both = false, own: Record<string, IUniform> = {}) => keep(new ShaderMaterial({
    glslVersion: GLSL3, vertexShader: glsl.SOLID_VERTEX, fragmentShader: glsl.SOLID_FRAGMENT,
    defines: Object.fromEntries(defines.map((name) => [name, ''])), uniforms: { ...shared, uScale: { value: size }, ...own },
    side: both ? DoubleSide : FrontSide,
  }));
  /** Laid over what is there by its alpha, colours already multiplied by it. */
  const laid = { transparent: true, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor } as const;
  const put = <T extends Mesh | Points>(scene: Scene | Group, thing: T, order = 0): T => {
    thing.frustumCulled = false;
    thing.renderOrder = order;
    scene.add(thing);
    return thing;
  };

  /* ---- behind the cards ---- */
  const far = shader(glsl.FAR_FRAGMENT, shared);
  put(back, new Mesh(quad.geometry, far), -10);
  put(back, new Mesh(models.bed, solid(['BED'])), -2);
  const alive = solid(['SWAY'], 1, true);
  put(back, new Mesh(models.reef, alive), -3);
  if (models.wings) put(back, new Mesh(models.wings, alive), -3);
  const lay = keep(new ShaderMaterial({ glslVersion: GLSL3, vertexShader: glsl.QUAD_VERTEX, fragmentShader: glsl.SHAFT_LAY, uniforms: shared, ...laid, depthTest: false }));
  put(back, new Mesh(quad.geometry, lay), 20);

  /* ---- in front of them ---- */
  const chest = new Group();
  // As the bake had it: turned a little, sunk at one end.
  chest.matrixAutoUpdate = false;
  chest.matrix.makeTranslation(CHEST).multiply(new Matrix4().makeRotationY((-16 * Math.PI) / 180))
    .multiply(new Matrix4().makeRotationZ((-5 * Math.PI) / 180)).multiply(new Matrix4().makeRotationX((5 * Math.PI) / 180));
  front.add(chest);
  put(chest, new Mesh(models.chest, solid(['HERO'])));
  put(chest, new Mesh(models.hoard, solid(['HERO', 'INSIDE'])));
  const lid = put(chest, new Mesh(models.lid, solid(['HERO'], 1, true)));
  lid.position.set(0, 0.27, -0.20);
  const keeper = put(front, new Mesh(models.keeper, solid(['HERO'])));
  const arms = put(front, new Mesh(keep(armShape()), solid(['HERO', 'ARMS'])));
  const diver = put(front, new Mesh(models.diver, solid(['HERO', 'DIVER'], DIVER_SIZE, true)));
  diver.scale.setScalar(DIVER_SIZE);
  diver.rotation.order = 'YZX';
  const coin = put(front, new Mesh(models.coin, solid(['HERO'])));
  const pearl = put(front, new Mesh(keep(pearlShape()), solid(['HERO'])));

  const fishSkin = solid(['FISH'], 0.2, true, { uMove: { value: new Vector4(8.5) } });
  const shoal = (scene: Scene, count: number) => {
    const mesh = put(scene, new InstancedMesh(models.fish, fishSkin, count));
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    throwAway.push(mesh);
    return mesh;
  };
  const nearFish = shoal(front, NEAR_FISH), farFish = shoal(back, FAR_FISH);

  const card = (fragmentShader: string, place: Vector4) => keep(new ShaderMaterial({
    glslVersion: GLSL3, vertexShader: glsl.CARD_VERTEX, fragmentShader, uniforms: { ...shared, uPlace: { value: place } }, ...laid, depthTest: false,
  }));
  const beamPlace = new Vector4(0, 0, 0, 1.15);
  const glow = put(front, new Mesh(quad.geometry, card(glsl.GOLD_FRAGMENT, new Vector4(MOUTH.x, MOUTH.y + 0.45, MOUTH.z, 1.6))), 5);
  const beam = put(front, new Mesh(quad.geometry, card(glsl.BEAM_FRAGMENT, beamPlace)), 6);

  /* ---- what floats ---- */
  const points = (scene: Scene, count: number, what: string, order: number, more: Record<string, string> = {}, own: Record<string, IUniform> = {}) => {
    const shape = keep(new BufferGeometry());
    const seed = new Float32Array(count * 4).map(() => Math.random());
    shape.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
    shape.setAttribute('seed', new BufferAttribute(seed, 4));
    return put(scene, new Points(shape, keep(new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: glsl.POINT_VERTEX, fragmentShader: glsl.POINT_FRAGMENT,
      defines: { UP_TO: String(Math.max(count, 1)), [what]: '', ...more }, uniforms: { ...shared, ...own }, ...laid,
    }))), order);
  };
  const placed = (count: number) => ({
    uAt: { value: Array.from({ length: count }, () => new Vector4()) }, uSee: { value: new Array<number>(count).fill(0) },
  });
  const none = placed(1);
  // Specks do not use the placed list; it is only there because they share a shader.
  const specks = (count: number, scene: Scene, deep: string) => points(scene, count, 'SNOW', 8, { DEEP: deep, UP_TO: '1' }, none);
  specks(230, back, '5.0');
  const dust = specks(46, front, '3.0');
  const bubbles = placed(BUBBLES), silt = placed(SILT), glint = placed(2);
  const cloud = points(front, SILT, 'SILT', 4, {}, silt);
  const breaths = points(front, BUBBLES, 'BUBBLE', 9, {}, bubbles);
  const glints = points(front, 2, 'GLINT', 10, {}, glint);

  const UP = new Vector3(0, 1, 0), ASIDE = new Vector3(0, 0, 1), tilt = new Quaternion();
  const step = new Matrix4(), turn = new Quaternion(), where = new Vector3(), ahead = new Vector3(), big = new Vector3();

  /** A shoal goes round a slow loop; each fish keeps its place in it, more or less. The light brings them in, the diver scatters them. */
  function swim(mesh: InstancedMesh, count: number, time: number, half: number, now: Pose, near: boolean) {
    const at = (i: number, t: number, out: Vector3) => {
      const a = Math.sin(i * 12.9898) * 43758.5453, r1 = a - Math.floor(a), b = Math.sin(i * 78.233) * 12543.123, r2 = b - Math.floor(b), c = Math.sin(i * 39.425) * 24634.634, r3 = c - Math.floor(c);
      const lap = near ? 26 : 38, u = ((t / lap + (near ? 0.62 : 0.1)) % 1) * Math.PI * 2 + (r1 - 0.5) * (near ? 0.42 : 0.6);
      const loose = near ? 1 : 1.5;
      out.set(
        Math.cos(u) * (half + (near ? 0.9 : 2.2)) + (r2 - 0.5) * loose,
        (near ? UNDER_CARDS - 0.16 : 0.2) + Math.sin(u * 2 + 0.6) * (near ? 0.07 : 0.75) + (r3 - 0.5) * (near ? 0.26 : 0.93) + Math.sin(t * 0.9 + i) * 0.05,
        near ? 0.35 + Math.sin(u) * 0.35 + (r1 - 0.5) * 0.4 : -2.6 + Math.sin(u) * 1.5 + (r1 - 0.5) * 1.4,
      );
      if (near) {
        // Round the open chest, in its light.
        const q = t * 0.42 + i * 0.72, ring = 0.72 + r2 * 0.42;
        ahead.set(MOUTH.x + Math.cos(q) * ring, UNDER_CARDS - 0.36 + r3 * 0.30 + Math.sin(q * 1.7) * 0.05, MOUTH.z + Math.sin(q) * 0.55 - 0.1);
        out.lerp(ahead, now.drawn * (i % 3 === 0 ? 0 : 1));
      }
      out.y += now.fright * (r2 - 0.3) * (near ? 0.12 : 0.6);
      out.x += now.fright * (r1 - 0.5) * 2.4;
    };
    for (let i = 0; i < count; i += 1) {
      at(i, time, where);
      at(i, time + 0.12, big);
      ahead.copy(big).sub(where);
      const pace = ahead.length();
      ahead.divideScalar(Math.max(pace, 1e-4));
      // Level swimmers: they turn to face where they go but hardly tip.
      const yaw = Math.atan2(ahead.z, -ahead.x), tip = Math.asin(Math.max(-0.5, Math.min(0.5, ahead.y * 0.7)));
      turn.setFromAxisAngle(UP, yaw).multiply(tilt.setFromAxisAngle(ASIDE, -tip));
      const size = (near ? 0.145 : 0.21) * (0.78 + 0.44 * Math.abs(Math.sin(i * 5.1)));
      mesh.setMatrixAt(i, step.compose(where, turn, big.setScalar(size)));
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  /** Breaths: a handful of bubbles every few seconds from the diver's mouth, and a few when the lid goes. */
  function breathe(time: number, half: number) {
    const every = 3.4, last = Math.floor(time / every);
    for (let i = 0; i < BUBBLES; i += 1) {
      const slot = bubbles.uAt.value[i]!;
      if (i >= BUBBLES - 8) {
        // From the chest, as it opens; now and then one leaks out before that.
        const n = i - (BUBBLES - 8), t = ((time % LOOP) + LOOP) % LOOP, born = n < 6 ? 11.1 + n * 0.16 : n === 6 ? 3.2 : 26.4, age = t - born;
        const r = Math.abs(Math.sin(n * 7.7));
        slot.set(MOUTH.x + (r - 0.5) * 0.36 + Math.sin(age * 5 + n) * 0.03, MOUTH.y + 0.02 + age * (0.62 + r * 0.25), MOUTH.z + 0.1, 0.012 + r * 0.02 + age * 0.002);
        bubbles.uSee.value[i] = age > 0 && age < 6 ? Math.min(1, age * 5) * Math.min(1, (6 - age) * 0.8) : 0;
        continue;
      }
      const breath = last - (i % 2), n = Math.floor(i / 2), born = breath * every + n * 0.075, age = time - born;
      const r1 = Math.abs(Math.sin(n * 12.9 + breath * 3.7)), r2 = Math.abs(Math.sin(n * 4.1 + breath * 9.2));
      const from = pose(born, half).lips;
      const rise = 0.50 + r1 * 0.42;
      slot.set(
        from.x + 0.02 + Math.sin(age * (4 + r2 * 3) + n) * 0.035 * Math.min(age, 1.4) + (r2 - 0.5) * 0.10 * Math.min(age, 1),
        from.y + 0.03 + age * rise, from.z + 0.08 + (r1 - 0.5) * 0.12, (0.009 + r1 * r1 * 0.030) * (1 + age * 0.12),
      );
      bubbles.uSee.value[i] = age > 0 && time > 1 ? Math.min(1, age * 7) * Math.max(0, 1 - age / 5.2) : 0;
    }
  }

  /** The diver goes with what they carry. The chest and its keeper leave their shape in that sheet and nothing else, so an arm still passes before a hand. */
  const carried = [diver, coin, pearl, beam, glints], stays = [glow, dust, cloud, breaths, nearFish], solids = [chest.children, keeper, arms].flat() as Mesh[];
  function only(part: Part) {
    if (part === 'sea') for (const thing of carried) thing.visible = false;
    else beam.visible = glints.visible = true;
    for (const thing of stays) thing.visible = part !== 'diver';
    for (const thing of solids) {
      (thing.material as ShaderMaterial).colorWrite = part !== 'diver';
      thing.renderOrder = part === 'diver' ? -1 : 0;
    }
  }

  let was = { width: 0, height: 0, scale: 0 };

  /** Frames the band: its width decides how much of the sea is seen, and the bed always lies at its foot. */
  function frame(width: number, height: number, scale: number) {
    if (was.width === width && was.height === height && was.scale === scale) return;
    was = { width, height, scale };
    renderer.setPixelRatio(scale);
    renderer.setSize(width, height, false);
    const half = width / UNIT / 2, top = height / UNIT + FLOOR, near = 1, k = near / EYE;
    camera.projectionMatrix.makePerspective(-half * k, half * k, top * k, FLOOR * k, near, 60);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    shared.uView.value.set(half, top, FLOOR, EYE);
    shared.uPixels.value = UNIT * scale;
    shafts.setSize(Math.max(8, Math.round(width / 3)), Math.max(8, Math.round(height / 3)));
  }

  function update(time: number) {
    const half = was.width / UNIT / 2, now = pose(time, half), t = ((time % LOOP) + LOOP) % LOOP;
    shared.uTime.value = time;
    shared.uChest.value.w = now.gold;
    shared.uOpen.value = 0.06 + now.lid * 1.15;
    shared.uLamp.value.set(now.torch.x, now.torch.y, now.torch.z, now.torchOn);
    shared.uLampWay.value.copy(now.torchWay);
    beamPlace.set(now.torch.x + now.torchWay.x * 0.5, now.torch.y + now.torchWay.y * 0.5, now.torch.z, 1.15);
    shared.uMove.value.set(now.diver.beat, now.diver.kick, 0, 0);

    diver.position.copy(now.diver.at);
    diver.rotation.set(now.diver.roll, now.diver.yaw, now.diver.pitch);
    diver.visible = t > 1.4 && t < 28.2;
    lid.rotation.x = -now.lid * 1.92;
    keeper.visible = now.keeper.rise > 0.01;
    arms.visible = keeper.visible;
    keeper.position.copy(now.keeper.at);
    // It is modelled looking along -x: turned to the diver, and a little to the reader as it waves.
    keeper.rotation.set(0, Math.PI - 0.62 - now.keeper.look * 1.1, Math.sin(time * 0.9) * 0.05 - 0.04);
    const breath = KEEPER_SIZE + Math.sin(time * 1.9) * 0.022;
    keeper.scale.set(breath, 2 * KEEPER_SIZE - breath, breath);
    if (arms.visible) bendArms(shared.uArms.value, now, time);
    pearl.visible = now.pearl.seen;
    pearl.position.copy(now.pearl.at);
    coin.visible = now.coin.seen;
    coin.position.copy(now.coin.at);
    coin.rotation.set(1.25 + Math.sin(time * 1.1) * 0.35, time * 0.7, 0.2);

    swim(nearFish, NEAR_FISH, time, half, now, true);
    swim(farFish, FAR_FISH, time, half, now, false);
    breathe(time, half);
    for (let i = 0; i < SILT; i += 1) {
      // The lid throws up the dust of years, and again a little as it shuts.
      const r = Math.abs(Math.sin(i * 9.1)), second = i % 3 === 0, age = t - (second ? 23.2 : 10.9), side = i % 2 ? 1 : -1;
      silt.uAt.value[i]!.set(MOUTH.x + side * (0.10 + r * 0.26 + age * 0.045), MOUTH.y - 0.20 + r * 0.14 + age * 0.05, MOUTH.z + 0.18, 0.16 + r * 0.14 + age * 0.05);
      silt.uSee.value[i] = age > 0 ? Math.min(1, age * 2.2) * Math.max(0, 1 - age / 5.5) * (second ? 0.30 : 0.42) : 0;
    }
    glint.uAt.value[0]!.set(now.coin.at.x, now.coin.at.y, now.coin.at.z + 0.05, 0.07 + now.coin.shine * 0.20);
    glint.uSee.value[0] = now.coin.seen ? 0.05 + now.coin.shine * 0.9 : 0;
    glint.uAt.value[1]!.set(now.pearl.at.x - 0.008, now.pearl.at.y + 0.01, now.pearl.at.z + 0.05, 0.07);
    glint.uSee.value[1] = now.pearl.seen ? 0.14 + 0.06 * Math.sin(time * 3) : 0;
  }

  return {
    frame,
    /** Has the shaders built off to the side, where the browser can, so the page does not stop for them. */
    ready: async () => { await renderer.compileAsync(back, camera); await renderer.compileAsync(front, camera); },
    /** Draws the moment, handing over each sheet as it is done. */
    draw(time: number, part: Part, take: (sheet: 'back' | 'front') => void) {
      update(time);
      only(part);
      bake(netBake, net);
      bake(shaftBake, shafts);
      renderer.render(back, camera);
      take('back');
      renderer.render(front, camera);
      take('front');
    },
    dispose() {
      for (const thing of throwAway) thing.dispose();
      for (const shape of Object.values(models)) shape.dispose();
    },
  };
}
export type World = ReturnType<typeof buildWorld>;

function pearlShape(): BufferGeometry {
  const ball = new SphereGeometry(0.026, 20, 14);
  const n = ball.getAttribute('position').count;
  const facing = new Float32Array(n * 4), tint = new Uint8Array(n * 4);
  const from = ball.getAttribute('normal');
  for (let i = 0; i < n; i += 1) {
    facing.set([from.getX(i), from.getY(i), from.getZ(i), 0], i * 4);
    tint.set([250, 240, 232, 255], i * 4);
  }
  ball.setAttribute('facing', new BufferAttribute(facing, 4));
  ball.setAttribute('tint', new BufferAttribute(tint, 4, true));
  ball.setAttribute('kind', new BufferAttribute(new Float32Array(n).fill(7 + 255 * 256), 1));
  return ball;
}
