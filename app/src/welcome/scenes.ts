import {
  AdditiveBlending, CatmullRomCurve3, DoubleSide, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Plane,
  PlaneGeometry, PointLight, Quaternion, SphereGeometry, SpotLight, TubeGeometry, Vector3, type Object3D, type Scene,
} from 'three';
import {
  BODY, DISPLAY, GOLD, RED, at, ball, bit, botGeometry, box, drawn, face, fuse, group, kraft, land, makeBird, makeBooks, makeBot, makeCard,
  makeCarton, makeConfetti, makeFinder, makeFrame, makePhone, makePlane, makePlant, makeSneaker, makeTick, mix, outBack, outCubic, panel,
  ring, rod, smooth, solid, stuff, type Paintwork,
} from './kit';
import { LAND } from './land';

/**
 * The eleven pictures of the welcome tour, in page order.
 *
 * `tick(t, now)`: `t` is seconds since the page was first opened, and drives
 * the story of the picture - it plays once and holds its ending. `now` runs
 * on for ever, for what never stops moving. A huge `t` must draw the finished
 * picture: that is what somebody who has asked for less motion sees.
 */
export interface Built {
  sky: string;
  tick(t: number, now: number): void;
  sun?: string;
  power?: number;
  fill?: number;
}
type Make = (scene: Scene) => Built;

/** A floor that curves up into a wall, so no edge ever shows. */
function room(scene: Scene, wall: string, floor: string, floorY: number, wallZ = -1.5) {
  const back = new Mesh(new PlaneGeometry(40, 24), stuff(wall, 0.95));
  back.position.set(0, floorY + 11.9, wallZ);
  back.receiveShadow = true;
  const ground = new Mesh(new PlaneGeometry(40, 14), stuff(floor, 0.85));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, floorY, wallZ + 7);
  ground.receiveShadow = true;
  scene.add(back, ground);
}
function plank(y: number, ink = '#B9784A') {
  return solid(box(14, 0.16, 1.5, 0.03), stuff(ink, 0.6), [0, y - 0.08, -0.35]);
}
function put<T extends Object3D>(thing: T, x: number, y: number, z = 0, size = 1, turn = 0): T {
  thing.position.set(x, y, z);
  thing.scale.setScalar(size);
  thing.rotation.y = turn;
  return thing;
}
/** Fades a glowing thing without touching what else shares its colour. */
const glowing = (ink: string, opacity: number) => new MeshBasicMaterial({ color: ink, transparent: true, opacity, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, toneMapped: false });

/* ── 1 and 7: the shelf ── */
const SHELF = -1.02;
function furnish(scene: Scene) {
  const back = new Mesh(new PlaneGeometry(40, 24), stuff('#5B3FA8', 0.95));
  back.position.z = -1.1;
  back.receiveShadow = true;
  scene.add(back, plank(SHELF), plank(1.32), plank(-3.1));
  const above = [put(makeBooks(), -1.2, 1.32, -0.3), put(makePlant(), 1.25, 1.32, -0.2, 1.1), put(makeBird(), 0.2, 1.32, -0.2)];
  const below = [put(makeBooks(), 0.7, -3.1, -0.3, 1.2), put(makeSneaker('#12998F', '#FFFFFF'), -0.9, -3.1, -0.1, 1.2, 0.3), put(makeFrame(), 2.6, -3.1, -0.4)];
  const row = [
    put(makeSneaker(), -1.3, SHELF, 0.1, 1.08, 0.35), put(makeFrame(), -1.42, SHELF, -0.55, 1.3, 0.12),
    put(makeCard(), 1.02, SHELF, -0.1, 1.1, -0.28), put(makeBird(), 1.62, SHELF, 0.12, 1.02, -0.4),
    put(makeBooks(), 2.35, SHELF, -0.3, 1.15), put(makePlant(), -2.5, SHELF, -0.2, 1.2),
  ];
  scene.add(...above, ...below, ...row);
  return row;
}
const shelf: Make = (scene) => {
  const row = furnish(scene);
  const sizes = row.map((thing) => thing.scale.x);
  // The one that is missing: the shape of it, in light.
  const ghost = makeBot();
  const light = new MeshBasicMaterial({ color: '#FFC46B', transparent: true, opacity: 0.2, depthWrite: false, blending: AdditiveBlending, toneMapped: false });
  ghost.traverse((part) => { if (part instanceof Mesh) { part.material = light; part.castShadow = false; } });
  put(ghost, -0.12, SHELF, 0.05, 1.32);
  const spot = new SpotLight('#FFD08A', 0, 7, 0.34, 0.7, 1.2);
  spot.position.set(-0.12, 2.9, 2.2);
  spot.target.position.set(-0.12, SHELF, 0);
  scene.add(ghost, spot, spot.target);
  return {
    sky: '#5B3FA8', power: 2.3,
    tick(t, now) {
      row.forEach((thing, n) => land(thing, t, 0.15 + n * 0.2, SHELF, 3.4, 0.9, sizes[n]!));
      const on = smooth(at(t, 1.7, 0.9));
      spot.intensity = on * 34;
      ghost.visible = on > 0;
      light.opacity = on * (0.2 + Math.sin(now * 2) * 0.07);
      ghost.rotation.y = Math.sin(now * 0.8) * 0.35;
    },
  };
};
const home: Make = (scene) => {
  furnish(scene);
  const carton = makeCarton(1.12, 1, 0.92, 'FIGMARK');
  const bot = makeBot();
  const paper = makeConfetti(70, 4.4);
  paper.position.set(-0.12, SHELF, 0.45);
  const warm = new PointLight('#FFD08A', 0, 4, 1.4);
  warm.position.set(-0.12, SHELF + 0.5, 0.5);
  scene.add(carton, bot, paper, warm);
  return {
    sky: '#5B3FA8', power: 2.6,
    tick(t, now) {
      land(carton, t, 0.3, SHELF, 3.4, 0.95);
      const gone = smooth(at(t, 3.5, 0.5));
      carton.position.x = -0.12;
      carton.position.z = 0.1;
      // It rocks once: something in there wants out.
      const knock = at(t, 1.35, 0.5);
      carton.rotation.z = Math.sin(knock * Math.PI * 4) * 0.06 * (1 - knock);
      carton.flaps(outBack(at(t, 1.95, 0.5)));
      if (gone > 0) carton.scale.setScalar(Math.max(0.001, 1 - gone));
      carton.visible = carton.visible && gone < 1;
      warm.intensity = at(t, 1.95, 0.4) * (1 - at(t, 3.2, 0.9)) * 26;
      const up = at(t, 2.15, 0.75);
      const down = at(t, 3.55, 0.45);
      bot.visible = up > 0;
      const size = 1.32 * mix(0.6, 1, outCubic(up));
      const high = mix(0.05, 0.46, outBack(up));
      bot.position.set(-0.12, SHELF + mix(high, 0, down * down), 0.1);
      const hit = Math.sin(at(t, 3.98, 0.28) * Math.PI) * 0.09;
      bot.scale.set(size * (1 + hit), size * (1 - hit), size * (1 + hit));
      bot.rotation.y = (1 - outCubic(at(t, 2.15, 1.7))) * Math.PI * 2 + Math.sin(now * 0.9) * 0.18;
      const wave = smooth(at(t, 4.2, 0.4));
      bot.right.rotation.z = mix(0.12, 2.55 + Math.sin(now * 7) * 0.25 * (Math.sin(now * 0.9) > -0.2 ? 1 : 0), wave);
      bot.head.rotation.z = wave * Math.sin(now * 1.8) * 0.08;
      paper.fly(t - 2.15, 0);
    },
  };
};

/* ── 2: a photo finds it ── */
const find: Make = (scene) => {
  const floor = -1.05;
  room(scene, '#0F8F86', '#0B726C', -3.4, -1.8);
  scene.add(solid(box(14, 0.2, 1.9, 0.04), stuff('#D79A62', 0.6), [0, floor - 0.1, -0.7]));
  // A desk that is not yours: a lamp, some books, and it.
  const desk = [put(makeBooks(), -2.0, floor, -0.75, 1.15), put(makePlant(), -0.05, floor, -0.9, 1.15)];
  const bot = put(makeBot(), -0.98, floor, -0.35, 1.18, 0.25);
  const finder = makeFinder(1.62, 2.3);
  const line = new Mesh(new PlaneGeometry(1.46, 0.5), new MeshBasicMaterial({
    map: drawn(8, 128, (pen, w, h) => {
      const fade = pen.createLinearGradient(0, 0, 0, h);
      fade.addColorStop(0, 'rgba(120,255,235,0)'); fade.addColorStop(0.92, 'rgba(120,255,235,.55)'); fade.addColorStop(1, 'rgba(235,255,252,1)');
      pen.clearRect(0, 0, w, h); pen.fillStyle = fade; pen.fillRect(0, 0, w, h);
    }), transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false,
  }));
  const corners = group(...([[-1, 1], [1, 1], [1, -1], [-1, -1]] as const).map(([x, y]) => {
    const hook = group(new Mesh(new PlaneGeometry(0.24, 0.035), glowing('#FFFFFF', 0.95)), new Mesh(new PlaneGeometry(0.035, 0.24), glowing('#FFFFFF', 0.95)));
    hook.children[0]!.position.x = -x * 0.105;
    hook.children[1]!.position.y = -y * 0.105;
    hook.position.set(x * 0.5, y * 0.82, 0);
    return hook;
  }));
  const flash = new Mesh(new PlaneGeometry(1.46, 2.14), glowing('#FFFFFF', 0));
  scene.add(...desk, bot, finder, line, corners, flash);
  return {
    sky: '#0F8F86',
    tick(t, now) {
      const come = outCubic(at(t, 0.1, 0.9));
      finder.position.set(-0.98 - (1 - come) * 0.7, -0.16 - (1 - come) * 3.2, 0.62);
      finder.rotation.z = (1 - come) * 0.5 + Math.sin(now * 1.1) * 0.008;
      const lock = outBack(at(t, 1.05, 0.4));
      corners.visible = lock > 0;
      corners.position.set(-0.98, -0.26, 0.6);
      corners.scale.setScalar(mix(1.35, 1, lock));
      const sweep = at(t, 1.4, 1.8);
      line.visible = sweep > 0 && sweep < 1;
      const pass = 1 - Math.abs(1 - ((sweep * 2) % 2));
      line.position.set(-0.98, mix(0.95, -1.05, smooth(pass)), 0.58);
      line.scale.y = sweep < 0.5 ? 1 : -1;
      flash.position.set(-0.98, -0.16, 0.64);
      const blink = t > 3.2 ? Math.max(0, 1 - (t - 3.2) / 0.35) : 0;
      (flash.material as MeshBasicMaterial).opacity = blink * 0.8;
      flash.visible = blink > 0;
      bot.rotation.y = 0.25 + Math.sin(now * 0.6) * 0.2;
      bot.head.rotation.y = Math.sin(now * 0.9) * 0.2;
    },
  };
};

/* ── 3: a shop you cannot see into, and the tick over its door ── */
function makeShop() {
  const stripes = Array.from({ length: 7 }, (_, n) => bit(box(0.345, 0.05, 0.62, 0.02), n % 2 ? '#FFFFFF' : '#FF4B3E', [-1.035 + n * 0.345, 0, 0]));
  const scallop = Array.from({ length: 7 }, (_, n) => bit(rod(0.172, 0.172, 0.05), n % 2 ? '#FFFFFF' : '#FF4B3E', [-1.035 + n * 0.345, 0, 0.3], [0, 0, 0]));
  const awning = fuse([...stripes, ...scallop], 0.7);
  awning.position.set(0, 1.42, 0.62);
  awning.rotation.x = 0.42;
  const slats = Array.from({ length: 13 }, (_, n) => bit(box(1.36, 0.082, 0.04, 0.02), n % 2 ? '#8E93B8' : '#A2A7CA', [-0.36, 0.2 + n * 0.09, 0.36]));
  const walls = fuse([
    bit(box(2.5, 1.95, 0.6, 0.04), '#FFE9C9', [0, 0.975, 0]), bit(box(2.62, 0.14, 0.72, 0.03), '#E2B679', [0, 1.98, 0]), bit(box(2.6, 0.12, 0.8, 0.02), '#C99A62', [0, 0.06, 0.02]),
    bit(box(1.5, 1.28, 0.05, 0.02), '#5C4A8E', [-0.36, 0.76, 0.3]), ...slats,
    bit(box(0.6, 1.28, 0.05, 0.02), '#3B2C70', [0.82, 0.76, 0.3]), bit(box(0.5, 1.18, 0.05, 0.02), '#7C4DFF', [0.82, 0.74, 0.33]),
    bit(ball(0.035), '#FFC229', [0.64, 0.72, 0.38]), bit(box(0.3, 0.36, 0.02, 0.02), '#BFE9F5', [0.82, 1.06, 0.355]),
  ], 0.65);
  return group(walls, awning);
}
const trust: Make = (scene) => {
  const floor = -1.4;
  room(scene, '#2A4BD0', '#2340B4', floor, -1.8);
  const shop = put(makeShop(), 0, floor, -0.5, 1.02);
  const tick = makeTick(0.62);
  const halo = new Mesh(ring(0.7, 0.016), glowing('#9FD8FF', 0));
  const boxes = [put(makeCarton(0.42, 0.34, 0.36), -1.5, floor, 0.35, 1, 0.3), put(makeCarton(0.36, 0.3, 0.34), -1.46, floor + 0.35, 0.33, 1, -0.2), put(makePlant(), 1.55, floor, 0.3, 1)];
  scene.add(shop, tick, halo, ...boxes);
  return {
    sky: '#2A4BD0', power: 2.9,
    tick(t, now) {
      const come = at(t, 1.5, 0.62);
      const fast = come * come;
      tick.visible = come > 0;
      const settle = Math.sin(at(t, 2.12, 0.5) * Math.PI * 2) * 0.09 * (1 - at(t, 2.12, 0.5));
      tick.position.set(0, mix(0.6, 0.14, fast), mix(5.5, 0.72, fast));
      tick.scale.setScalar(1 + settle);
      // Lands square on, then turns now and then so it catches the light.
      const spin = (now % 6) / 1.4;
      tick.rotation.y = come < 1 ? (1 - fast) * -Math.PI * 1.5 : t > 3.4 && spin < 1 ? smooth(spin) * Math.PI * 2 : Math.sin(now * 1.2) * 0.12;
      const wave = at(t, 2.1, 0.7);
      halo.visible = wave > 0 && wave < 1;
      halo.position.set(0, 0.14, 0.7);
      halo.scale.setScalar(mix(0.9, 2.4, outCubic(wave)));
      (halo.material as MeshBasicMaterial).opacity = (1 - wave) * 0.9;
      const jolt = Math.sin(at(t, 2.1, 0.3) * Math.PI) * 0.03;
      shop.scale.set(1.02 + jolt, 1.02 - jolt, 1.02);
    },
  };
};

/* ── 4: twenty who want the same one ── */
const fill: Make = (scene) => {
  const floor = -1.42;
  room(scene, '#E8532F', '#C9431F', floor, -2.4);
  const inks: Paintwork[] = [RED,
    { ...RED, body: '#2F7BFF', dark: '#1F57C4', heart: '#FFC229' }, { ...RED, body: '#8A4DFF', dark: '#6430C9', heart: '#6FF6EC' },
    { ...RED, body: '#19B38A', dark: '#0E8263', heart: '#FFF1DE' }, { ...RED, body: '#FFB61E', dark: '#D98A00', heart: '#FF4B3E' }];
  const steps = group(...[0, 1, 2, 3].map((n) => solid(box(9, 0.44 * (n + 1), 0.62, 0.04), stuff(n % 2 ? '#B5371A' : '#A32E14', 0.8), [0, floor + 0.22 * (n + 1), 0.75 - n * 0.6])));
  scene.add(steps);
  // Twenty places, front row last; the one nearest the middle of the front is yours.
  const seats = Array.from({ length: 20 }, (_, n) => {
    const tier = 3 - Math.floor(n / 5);
    return { x: ((n % 5) - 2) * 0.78, y: floor + 0.44 * (tier + 1), z: 0.75 - tier * 0.6, ink: 1 + ((n * 7 + tier) % 4) };
  });
  const yours = 17;
  const order = seats.map((_, n) => n).filter((n) => n !== yours);
  const starts = seats.map((_, n) => (n === yours ? 3.1 : order.indexOf(n) < 11 ? 0.1 + order.indexOf(n) * 0.045 : 1.1 + (order.indexOf(n) - 11) * 0.2));
  const crowd = inks.slice(1).map((ink, kind) => {
    const who = seats.map((_, n) => n).filter((n) => n !== yours && seats[n]!.ink === kind + 1);
    const mesh = new InstancedMesh(botGeometry(ink), new MeshStandardMaterial({ vertexColors: true, roughness: 0.32 }), who.length);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return { mesh, who };
  });
  const bot = makeBot();
  const seat = seats[yours]!;
  put(bot, seat.x, seat.y, seat.z, 0.56);
  const spot = new SpotLight('#FFE3A3', 0, 9, 0.16, 0.6, 1);
  spot.position.set(seat.x, 3.2, 4);
  spot.target = bot;
  const paper = makeConfetti(80, 4.6);
  paper.position.set(0, floor + 0.42, 1.2);
  scene.add(bot, spot, paper);
  const put4 = new Matrix4();
  const none = new Quaternion();
  return {
    sky: '#E8532F', power: 2.7,
    tick(t, now) {
      for (const { mesh, who } of crowd) {
        who.forEach((n, slot) => {
          const { x, y, z } = seats[n]!;
          const k = at(t, starts[n]!, 0.7);
          const fell = k < 1 ? 3 * (1 - outCubic(k) * (1 + 0.06 * Math.sin(k * Math.PI))) : 0;
          // They jump when it fills.
          const cheer = t > 3.7 ? Math.max(0, Math.sin((t - 3.7) * 7 - Math.abs(x) * 1.6)) * 0.16 * Math.max(0, 1 - (t - 3.7) / 2.4) : 0;
          put4.compose(new Vector3(x, y + fell + cheer, z), none, new Vector3().setScalar(k > 0 ? 0.56 : 0.0001));
          mesh.setMatrixAt(slot, put4);
        });
        mesh.instanceMatrix.needsUpdate = true;
      }
      land(bot, t, starts[yours]!, seat.y, 3, 0.8, 0.56);
      bot.rotation.y = Math.sin(now * 1.1) * 0.25;
      const joy = smooth(at(t, 3.9, 0.3));
      bot.left.rotation.z = mix(-0.12, -2.6 + Math.sin(now * 8) * 0.15, joy);
      bot.right.rotation.z = mix(0.12, 2.6 - Math.sin(now * 8) * 0.15, joy);
      spot.intensity = smooth(at(t, 2.6, 0.5)) * 20;
      paper.fly(t - 3.7, -0.4);
    },
  };
};

/* ── 5: Sunday morning, who has paid ── */
const BUYERS: Array<[string, string, string]> = [['Asha', '₹3,450', '#FF8FB8'], ['Rohan', '₹3,450', '#6FD3EE'], ['Meera', '₹3,450', '#FFC229'], ['Dev', '₹1,725', '#4CC38A']];
function paintPaid(paid: number) {
  return (pen: CanvasRenderingContext2D, w: number, h: number) => {
    pen.fillStyle = '#FFFFFF'; pen.fillRect(0, 0, w, h);
    panel(pen, 0, 0, w, 150, 0, '#7C4DFF');
    pen.fillStyle = '#FFFFFF'; pen.textAlign = 'left';
    pen.font = `700 40px ${DISPLAY}`; pen.fillText('Tokyo lot', 32, 82);
    pen.font = `500 25px ${BODY}`; pen.fillText(paid === 4 ? 'Everyone has paid' : `${paid + 16} of 20 paid`, 32, 120);
    BUYERS.forEach(([name, sum, ink], n) => {
      const y = 176 + n * 122;
      const done = n < paid;
      panel(pen, 20, y, w - 40, 108, 24, done ? '#E9F9F0' : '#F4F1FB');
      pen.fillStyle = ink; pen.beginPath(); pen.arc(68, y + 54, 29, 0, 7); pen.fill();
      pen.fillStyle = '#1C1438'; pen.textAlign = 'center'; pen.font = `700 28px ${DISPLAY}`; pen.fillText(name.charAt(0), 68, y + 64);
      pen.textAlign = 'left'; pen.font = `600 29px ${BODY}`; pen.fillText(name, 112, y + 49);
      pen.fillStyle = '#6A6188'; pen.font = `500 24px ${BODY}`; pen.fillText(sum, 112, y + 82);
      panel(pen, w - 164, y + 28, 124, 52, 26, done ? '#148A57' : '#FFC229');
      pen.fillStyle = done ? '#FFFFFF' : '#1C1438'; pen.textAlign = 'center'; pen.font = `700 24px ${BODY}`; pen.fillText(done ? 'Paid' : 'Remind', w - 102, y + 62);
    });
  };
}
const pay: Make = (scene) => {
  const floor = -1.28;
  room(scene, '#F2B33D', '#B9784A', floor, -2);
  const screen = drawn(440, 700, paintPaid(1));
  const phone = put(makePhone(1.5, 2.36, screen), -0.72, floor + 1.17, 0.1, 1, 0.22);
  phone.rotation.x = -0.1;
  const stand = solid(box(0.9, 0.16, 0.6, 0.06), stuff('#FFF1DC', 0.6), [-0.72, floor + 0.08, 0.05]);
  const mug = put(fuse([
    bit(rod(0.3, 0.26, 0.56, 40), '#FF5D4A', [0, 0.28, 0]), bit(rod(0.265, 0.265, 0.02, 40), '#FFF1DE', [0, 0.561, 0]), bit(rod(0.24, 0.24, 0.022, 40), '#5A2E18', [0, 0.565, 0]),
    bit(ring(0.16, 0.045), '#FF5D4A', [0.34, 0.29, 0]), bit(rod(0.42, 0.36, 0.04, 40), '#FFF1DC', [0, 0.02, 0]),
  ], 0.3), 1.36, floor, -0.45, 1.05, -0.3);
  const wisp = drawn(64, 128, (pen, w, h) => {
    pen.clearRect(0, 0, w, h);
    for (let n = 0; n < 22; n += 1) {
      const y = h * (0.12 + n * 0.036);
      const soft = pen.createRadialGradient(w / 2 + Math.sin(n * 0.6) * 9, y, 0, w / 2 + Math.sin(n * 0.6) * 9, y, 17);
      soft.addColorStop(0, 'rgba(255,255,255,.13)'); soft.addColorStop(1, 'rgba(255,255,255,0)');
      pen.fillStyle = soft; pen.fillRect(0, 0, w, h);
    }
  });
  const steam = [0, 1, 2].map(() => new Mesh(new PlaneGeometry(0.42, 0.8), new MeshBasicMaterial({ map: wisp, transparent: true, depthWrite: false })));
  // One stack of coins per person; it lands as they pay.
  const coin = () => fuse([bit(rod(0.2, 0.2, 0.055, 40), '#F5B81F'), bit(ring(0.175, 0.012), '#C98500', [0, 0.028, 0], [Math.PI / 2, 0, 0])], 0.28, 0.55);
  const coins = Array.from({ length: 16 }, (_, n) => {
    const stack = Math.floor(n / 4);
    return put(coin(), 0.5 + (stack % 2) * 0.5 + (stack > 1 ? 0.24 : 0), 0, 0.12 + Math.floor(stack / 2) * 0.46 + (n % 3) * 0.012, 1, n);
  });
  scene.add(phone, stand, mug, ...steam, ...coins);
  let shown = 1;
  return {
    sky: '#F2B33D', sun: '#FFE7B8', power: 3,
    tick(t, now) {
      const paid = 1 + [1.2, 2.1, 3].filter((when) => t >= when).length;
      if (paid !== shown) { shown = paid; screen.redraw(paintPaid(paid)); }
      coins.forEach((one, n) => land(one, t, [0.3, 1.25, 2.15, 3.05][Math.floor(n / 4)]! + (n % 4) * 0.09, floor + 0.03 + (n % 4) * 0.058, 2.8, 0.7));
      phone.rotation.y = 0.22 + Math.sin(now * 0.7) * 0.05;
      const buzz = [1.2, 2.1, 3].reduce((sum, when) => sum + (t > when && t < when + 0.25 ? Math.sin((t - when) * 90) : 0), 0);
      phone.rotation.z = buzz * 0.012;
      steam.forEach((puff, n) => {
        const k = (now * 0.22 + n / 3) % 1;
        puff.position.set(1.36 + Math.sin(now + n * 2) * 0.05, floor + 0.85 + k * 0.75, -0.44 + n * 0.01);
        puff.scale.set(0.7 + k * 0.6, 0.8 + k * 0.5, 1);
        (puff.material as MeshBasicMaterial).opacity = Math.sin(k * Math.PI) * 0.75;
      });
    },
  };
};

/* ── 6: Tokyo to Mumbai ── */
const R = 1.62;
const TOKYO: [number, number] = [139.7, 35.7];
const MUMBAI: [number, number] = [72.9, 19.1];
function onGlobe([lon, lat]: [number, number], r = R) {
  const phi = ((90 - lat) * Math.PI) / 180;
  const theta = ((lon + 180) * Math.PI) / 180;
  return new Vector3(-r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta));
}
const track: Make = (scene) => {
  const map = drawn(2048, 1024, (pen, w, h) => {
    const sea = pen.createLinearGradient(0, 0, 0, h);
    sea.addColorStop(0, '#1C6FD8'); sea.addColorStop(0.5, '#1B8FE0'); sea.addColorStop(1, '#1C6FD8');
    pen.fillStyle = sea; pen.fillRect(0, 0, w, h);
    pen.lineJoin = 'round';
    const trace = () => {
      for (const coast of LAND.split('|')) {
        const v = coast.split(' ').map(Number);
        // A coast that crosses the date line carries on past the map's edge, and
        // is drawn again a map's width away for the part that comes back in.
        for (const shift of [-360, 0, 360]) {
          let wrap = shift;
          pen.beginPath();
          for (let n = 0; n < v.length; n += 2) {
            const step = n > 1 ? v[n]! - v[n - 2]! : 0;
            if (step > 180) wrap -= 360;
            if (step < -180) wrap += 360;
            pen.lineTo(((v[n]! + wrap + 180) / 360) * w, ((90 - v[n + 1]!) / 180) * h);
          }
          pen.closePath();
          pen.fill(); pen.stroke();
        }
      }
    };
    pen.strokeStyle = 'rgba(150,225,255,.35)'; pen.lineWidth = 14; pen.fillStyle = 'rgba(0,0,0,0)'; trace();
    pen.strokeStyle = '#5CC98A'; pen.lineWidth = 3; pen.fillStyle = '#4DBE7C'; trace();
  });
  const globe = group();
  const ball3 = new Mesh(new SphereGeometry(R, 72, 48), new MeshStandardMaterial({ map, roughness: 0.62 }));
  ball3.receiveShadow = true;
  // The air round it: a soft ring of light behind.
  const air = new Mesh(new PlaneGeometry(R * 3, R * 3), new MeshBasicMaterial({
    map: drawn(256, 256, (pen, w, h) => {
      const glow = pen.createRadialGradient(w / 2, h / 2, w * 0.3, w / 2, h / 2, w * 0.45);
      glow.addColorStop(0, 'rgba(120,200,255,.95)'); glow.addColorStop(0.35, 'rgba(90,160,255,.4)'); glow.addColorStop(1, 'rgba(60,110,255,0)');
      pen.clearRect(0, 0, w, h); pen.fillStyle = glow; pen.fillRect(0, 0, w, h);
    }), transparent: true, depthWrite: false, toneMapped: false,
  }));
  air.position.set(0, -0.62, -1.7);
  const from = onGlobe(TOKYO);
  const to = onGlobe(MUMBAI);
  const points = Array.from({ length: 33 }, (_, n) => {
    const k = n / 32;
    return from.clone().lerp(to, k).normalize().multiplyScalar(R + 0.03 + Math.sin(k * Math.PI) * 0.42);
  });
  const way = new CatmullRomCurve3(points);
  const trailShape = new TubeGeometry(way, 96, 0.014, 8);
  const trail = new Mesh(trailShape, new MeshBasicMaterial({ color: '#FFFFFF', toneMapped: false }));
  const pin = (spot: Vector3, ink: string) => {
    const made = fuse([bit(ball(0.1), ink, [0, 0.27, 0]), bit(rod(0.055, 0.004, 0.24), ink, [0, 0.13, 0]), bit(ball(0.042), '#FFFFFF', [0, 0.27, 0.075])], 0.3);
    made.position.copy(spot);
    made.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), spot.clone().normalize());
    return made;
  };
  const start = pin(from, '#FF4B3E');
  const end = pin(to, '#FFC229');
  const plane = makePlane();
  globe.add(ball3, trail, start, end, plane);
  globe.position.set(0, -0.62, -1.1);
  const stars = Array.from({ length: 90 }, (_, n): [number, number, number] => [((n * 73) % 101) / 101 * 13 - 6.5, ((n * 47) % 97) / 97 * 9 - 4.5, 0.012 + (n % 4) * 0.006]);
  const dots = new InstancedMesh(new SphereGeometry(1, 6, 4), new MeshBasicMaterial({ color: '#FFFFFF', toneMapped: false }), stars.length);
  stars.forEach(([x, y, s], n) => dots.setMatrixAt(n, new Matrix4().makeScale(s, s, s).setPosition(x, y, -5)));
  scene.add(globe, air, dots);
  const total = trailShape.index!.count;
  const side = new Vector3();
  return {
    sky: '#0E1B52', power: 3.2, fill: 0.7,
    tick(t, now) {
      // Turned so the flight crosses the middle, tipped towards us.
      globe.rotation.set(0.42, -3.36 - (1 - outCubic(at(t, 0, 1.6))) * 1.3 + Math.sin(now * 0.3) * 0.05, 0, 'XYZ');
      const pop = (thing: Object3D, when: number) => { const k = at(t, when, 0.45); thing.visible = k > 0; thing.scale.setScalar(Math.max(0.001, outBack(k))); };
      pop(start, 0.9);
      const k = smooth(at(t, 1.3, 2.9));
      pop(end, 4);
      trail.visible = k > 0;
      trailShape.setDrawRange(0, Math.floor((total * k) / 48) * 48);
      const here = way.getPoint(Math.min(k, 0.999));
      const ahead = way.getTangent(Math.min(k, 0.999));
      const up = here.clone().normalize();
      side.crossVectors(ahead, up).normalize();
      plane.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(ahead, side.clone().cross(ahead), side));
      plane.position.copy(here).addScaledVector(up, 0.06);
      const seen = at(t, 1.1, 0.4) * (1 - at(t, 4.05, 0.4));
      plane.visible = seen > 0;
      plane.scale.setScalar(Math.max(0.001, 0.62 * outBack(seen)));
    },
  };
};

/* ── 8: three, two, one ── */
const paintDigit = (text: string) => (pen: CanvasRenderingContext2D, w: number, h: number) => {
  pen.fillStyle = '#FF2F6E'; pen.fillRect(0, 0, w, h);
  pen.fillStyle = '#FFFFFF'; pen.textAlign = 'center'; pen.textBaseline = 'middle';
  pen.font = `800 ${w * 0.78}px ${DISPLAY}`; pen.fillText(text, w / 2, h * 0.53);
};
const dropIt: Make = (scene) => {
  const floor = -1.4;
  room(scene, '#2B1060', '#22094F', floor, -2.4);
  const base = group(solid(rod(1.05, 1.15, 0.24, 64), stuff('#4A24A0', 0.35), [0, floor + 0.12, 0]), solid(rod(0.86, 0.9, 0.16, 64), stuff('#FFC229', 0.25, { metalness: 0.4 }), [0, floor + 0.32, 0]));
  const top = floor + 0.4;
  const digit = drawn(256, 256, paintDigit('3'));
  const lid = solid(box(1.62, 1.74, 1.3, 0.06), stuff('#FF2F6E', 0.4));
  const number = face(1.42, 1.42, digit, 0.4);
  number.position.z = 0.656;
  const cover = group(lid, number);
  const bot = makeBot(GOLD);
  bot.traverse((part) => { if (part instanceof Mesh) part.material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.2 }); });
  const cone = (x: number, ink: string) => {
    const beam = new Mesh(new PlaneGeometry(1.5, 5), new MeshBasicMaterial({
      map: drawn(64, 128, (pen, w, h) => {
        pen.clearRect(0, 0, w, h);
        for (let row = 0; row < h; row += 1) {
          const wide = mix(0.06, 1, row / h) * w;
          const soft = pen.createLinearGradient((w - wide) / 2, 0, (w + wide) / 2, 0);
          const a = 0.5 * (1 - row / h);
          soft.addColorStop(0, 'rgba(255,255,255,0)'); soft.addColorStop(0.5, `rgba(255,255,255,${a})`); soft.addColorStop(1, 'rgba(255,255,255,0)');
          pen.fillStyle = soft; pen.fillRect(0, row, w, 1);
        }
      }), color: ink, transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false,
    }));
    beam.geometry.translate(0, -2.5, 0);
    beam.position.set(x, 2.9, -0.9);
    return beam;
  };
  const beams = [cone(-1.7, '#FF6BA8'), cone(1.7, '#7FB6FF'), cone(0, '#FFE3A3')];
  const spot = new SpotLight('#FFE9B8', 0, 12, 0.3, 0.5, 1);
  spot.position.set(0, 4.5, 4);
  spot.target.position.set(0, -0.6, 0);
  const paper = makeConfetti(110, 5.2);
  paper.position.set(0, top, 0.5);
  scene.add(base, cover, bot, ...beams, spot, spot.target, paper);
  let shown = '3';
  return {
    sky: '#2B1060', power: 1.7, sun: '#E6D8FF',
    tick(t, now) {
      const count = t < 1.3 ? '3' : t < 2.1 ? '2' : '1';
      if (count !== shown) { shown = count; digit.redraw(paintDigit(count)); }
      const beat = [0.5, 1.3, 2.1].reduce((sum, when) => sum + (t > when ? Math.max(0, 1 - (t - when) / 0.35) : 0), 0);
      const go = at(t, 2.9, 0.6);
      cover.visible = go < 1;
      cover.position.set(0, top + 0.87 + go * go * 4.4, 0);
      lid.castShadow = go === 0;
      cover.rotation.set(0, Math.sin(now * 1.4) * 0.05, go * 0.35);
      cover.scale.setScalar(1 + beat * 0.07);
      bot.position.set(0, top, 0);
      const pop = at(t, 2.95, 0.6);
      bot.scale.setScalar(mix(1.05, 1.28, outBack(pop)));
      bot.rotation.y = (1 - outCubic(at(t, 2.95, 1.6))) * Math.PI * 2 + Math.sin(now * 0.9) * 0.4;
      const joy = smooth(at(t, 3.1, 0.35));
      bot.left.rotation.z = mix(-0.12, -2.5, joy);
      bot.right.rotation.z = mix(0.12, 2.5, joy);
      spot.intensity = mix(25, 48, at(t, 2.9, 0.3));
      beams.forEach((beam, n) => {
        beam.rotation.z = (n === 2 ? 0 : (n ? -1 : 1) * 0.32) + Math.sin(now * 0.8 + n * 2) * 0.16;
        (beam.material as MeshBasicMaterial).opacity = mix(0.35, 0.95, at(t, 2.9, 0.3));
      });
      paper.fly(t - 2.95, 0);
    },
  };
};

/* ── 9: the flight that was half empty ── */
const ship: Make = (scene) => {
  const floor = -1.35;
  room(scene, '#5CB8EC', '#5A6480', floor, -7);
  const mark = (x: number) => new Mesh(new PlaneGeometry(1.4, 0.12), stuff('#E9EDF7', 0.8)).translateX(x);
  const marks = [-4, -1.5, 1, 3.5].map((x) => { const one = mark(x); one.rotation.x = -Math.PI / 2; one.position.y = floor + 0.004; one.position.z = 1.7; return one; });
  const clouds = ([[-2.6, 1.5, -5.6, 1], [2.4, 2.1, -6, 1.3], [0.2, 2.9, -6.2, 0.9]] as const).map(([x, y, z, s]) => put(fuse([
    bit(ball(0.4), '#FFFFFF'), bit(ball(0.3), '#FFFFFF', [0.42, -0.06, 0]), bit(ball(0.28), '#FFFFFF', [-0.42, -0.08, 0]), bit(ball(0.24), '#FFFFFF', [0.76, -0.12, 0]),
  ], 1), x, y, z, s));
  const jet = put(makePlane(), 0.25, 0.42, -2.6, 2.9, -0.3);
  const dolly = fuse([
    bit(box(2.5, 0.09, 1.16, 0.03), '#C7CCE0', [0, 0.34, 0]), bit(box(2.3, 0.1, 0.16, 0.03), '#5B5F86', [0, 0.25, 0.36]), bit(box(2.3, 0.1, 0.16, 0.03), '#5B5F86', [0, 0.25, -0.36]),
    ...[-0.95, 0.95].flatMap((x) => [0.45, -0.45].map((z) => bit(rod(0.15, 0.15, 0.1), '#23203C', [x, 0.15, z], [Math.PI / 2, 0, 0]))),
    ...[-0.95, 0.95].map((x) => bit(rod(0.06, 0.06, 0.11), '#FFC229', [x, 0.15, 0.45], [Math.PI / 2, 0, 0])),
    bit(box(0.06, 1.0, 1.1, 0.02), '#FFC229', [-1.24, 0.86, 0]),
  ], 0.5);
  const tape = ['#FF4B3E', '#7C4DFF', '#19B38A', '#2F7BFF', '#FFC229'];
  const parcels = Array.from({ length: 12 }, (_, n) => {
    const one = solid(box(0.54, 0.45, 0.5, 0.02), kraft());
    const strip = solid(box(0.1, 0.458, 0.508, 0.01), stuff(tape[n % 5]!, 0.5));
    const level = Math.floor(n / 4);
    const made = group(one, strip);
    made.rotation.y = ((n * 7) % 5 - 2) * 0.03;
    return { made, x: -0.88 + (n % 4) * 0.585, y: 0.385 + 0.225 + level * 0.455, z: 0.02 };
  });
  const cart = group(dolly, ...parcels.map((one) => one.made));
  scene.add(...marks, ...clouds, jet, cart);
  return {
    sky: '#5CB8EC', power: 3.1,
    tick(t, now) {
      const roll = outCubic(at(t, 0, 1));
      cart.position.set(mix(-4.4, -0.1, roll), floor, 0.35);
      parcels.forEach(({ made, x, y, z }, n) => {
        made.position.set(x, y, z);
        // Six came with it; the other half drop in as they are booked.
        if (n >= 5) land(made, t, 1.2 + (n - 5) * 0.32, y, 3.4, 0.75);
      });
      jet.position.y = 0.42 + Math.sin(now * 0.9) * 0.02;
      clouds.forEach((cloud, n) => { cloud.position.x = [-2.6, 2.4, 0.2][n]! + Math.sin(now * 0.12 + n) * 0.5; });
    },
  };
};

/* ── 10: the grey kit comes alive ── */
const make: Make = (scene) => {
  const floor = -1.3;
  room(scene, '#F0668F', '#8A4B34', floor, -2);
  const lamp = put(fuse([
    bit(rod(0.32, 0.36, 0.07, 40), '#2A1650', [0, 0.035, 0]), bit(rod(0.028, 0.028, 1.5), '#2A1650', [-0.22, 0.72, 0], [0, 0, 0.3]), bit(rod(0.028, 0.028, 1), '#2A1650', [0, 1.78, 0], [0, 0, -1.0]), bit(ball(0.055), '#FFC229', [-0.43, 1.47, 0]),
    bit(rod(0.09, 0.32, 0.36, 40), '#FFC229', [0.5, 1.95, 0], [0, 0, 0.45]),
  ], 0.35), -1.42, floor, -0.55, 1);
  const table = solid(rod(0.72, 0.76, 0.13, 64), stuff('#FFF1DC', 0.4), [0.1, floor + 0.065, 0]);
  const top = floor + 0.13;
  const raw = makeBot({ body: '#C4C2D0', dark: '#A8A5B8', limb: '#D6D4E0', heart: '#B5B2C4', eye: '#D6D4E0', visor: '#A8A5B8' });
  const done = makeBot(RED);
  const size = 1.36;
  const under = new Plane(new Vector3(0, -1, 0), 0);
  const over = new Plane(new Vector3(0, 1, 0), 0);
  const cut = (thing: Object3D, plane: Plane, rough: number) => thing.traverse((part) => {
    if (part instanceof Mesh) part.material = new MeshStandardMaterial({ vertexColors: true, roughness: rough, clippingPlanes: [plane], clipShadows: true });
  });
  cut(raw, over, 0.85);
  cut(done, under, 0.26);
  put(raw, 0.1, top, 0, size);
  put(done, 0.1, top, 0, size);
  const brush = fuse([
    bit(rod(0.028, 0.045, 0.95), '#FFC229', [0, 0.72, 0]), bit(rod(0.05, 0.045, 0.16), '#D9DCEA', [0, 0.19, 0]), bit(ball(0.05), '#FF4B3E', [0, 0.06, 0], [0, 0, 0], [1, 2.1, 0.7]),
  ], 0.35);
  const pots = ([['#FF4B3E', 1.28, 0.55], ['#FFC229', 1.7, 0.3], ['#6FF6EC', 1.3, 0.05]] as const).map(([ink, x, z]) => put(fuse([
    bit(rod(0.17, 0.17, 0.26, 32), '#F7F4FF', [0, 0.13, 0]), bit(rod(0.145, 0.145, 0.02, 32), ink, [0, 0.262, 0]), bit(rod(0.174, 0.174, 0.12, 32), ink, [0, 0.12, 0]),
  ], 0.35), x, floor, z));
  const warm = new PointLight('#FFD9A0', 9, 5, 1.6);
  warm.position.set(-0.8, 0.75, 0.6);
  scene.add(lamp, table, raw, done, brush, ...pots, warm);
  return {
    sky: '#F0668F', power: 2.4,
    tick(t, now) {
      const k = smooth(at(t, 0.7, 3.6));
      const line = mix(top - 0.02, top + size * 1.3, k);
      under.constant = line;
      over.constant = -line;
      raw.rotation.y = done.rotation.y = Math.sin(now * 0.9) * 0.45;
      raw.visible = k < 1;
      const rest = smooth(at(t, 4.4, 0.6));
      const busy = Math.sin(now * 9) * 0.26;
      brush.position.set(mix(0.42 + busy, 1.28, rest), mix(line, floor + 0.2, rest), mix(0.5, 0.55, rest));
      brush.rotation.set(mix(0.5, 0.05, rest), 0, mix(-0.75 + busy * 0.3, -0.28, rest));
      const joy = smooth(at(t, 4.6, 0.4));
      done.right.rotation.z = raw.right.rotation.z = mix(0.12, 2.5 + Math.sin(now * 7) * 0.2 * (Math.sin(now * 0.9) > 0 ? 1 : 0), joy);
    },
  };
};

/* ── 11: the tick is yours ── */
const join: Make = (scene) => {
  const floor = -1.42;
  room(scene, '#3D4FE0', '#3142C4', floor, -2.4);
  const tick = makeTick(0.86);
  const around = [
    put(makeBot(), -1.38, floor, 0.1, 0.98, 0.35), put(makeSneaker(), 1.28, floor, 0.45, 0.92, -0.4), put(makeCard(), 1.5, floor, -0.55, 1.15, -0.3),
    put(makeBird(), -0.62, floor, 0.65, 0.78, 0.25), put(makeFrame(), -1.75, floor, -0.9, 1.35, 0.3), put(makeBot(GOLD), 0.55, floor, 0.35, 0.62, -0.2),
  ];
  const sizes = around.map((thing) => thing.scale.x);
  const halo = new Mesh(ring(0.98, 0.014), glowing('#BFE3FF', 0));
  const paper = makeConfetti(90, 4.6);
  paper.position.set(0, floor, 0.6);
  scene.add(tick, halo, paper, ...around);
  return {
    sky: '#3D4FE0', power: 2.9,
    tick(t, now) {
      const k = at(t, 0.1, 0.9);
      tick.visible = k > 0;
      tick.scale.setScalar(Math.max(0.001, outBack(k)));
      tick.position.set(0, 0.42 + Math.sin(now * 1.3) * 0.05, 0);
      tick.rotation.y = (1 - outCubic(at(t, 0.1, 1.5))) * -Math.PI * 4 + Math.sin(now * 0.8) * 0.4;
      const wave = at(t, 0.7, 0.8);
      halo.visible = wave > 0 && wave < 1;
      halo.position.set(0, 0.42, 0);
      halo.scale.setScalar(mix(0.8, 2.3, outCubic(wave)));
      (halo.material as MeshBasicMaterial).opacity = (1 - wave) * 0.9;
      around.forEach((thing, n) => land(thing, t, 0.8 + n * 0.17, floor, 3.6, 0.85, sizes[n]));
      paper.fly(t - 0.9, 0);
    },
  };
};

export const SCENES: Make[] = [shelf, find, trust, fill, pay, track, home, dropIt, ship, make, join];
