import {
  AmbientLight, Color, DirectionalLight, Mesh, NeutralToneMapping, PCFShadowMap, PMREMGenerator, PerspectiveCamera, Scene, WebGLRenderer,
  type Object3D, type Texture,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { clamp, forget } from './kit';
import { SCENES, type Built } from './scenes';

/**
 * Draws the welcome tour's pictures: one canvas behind every page.
 *
 * Each page's scene is built when its page is next door, and drawn into the
 * slice of the canvas its page covers, so a swipe shows both pictures sliding
 * past like the words above them. The camera looks straight ahead and its
 * image is shifted rather than tilted, so the plane z = 0 lines up exactly
 * with the 390 x 300 box the labels are drawn in, whatever the screen.
 */

const PICTURE = { w: 3.9, h: 3 };
const EYE = { y: 1.15, z: 9.5 };

/** Where one page's picture sits, in CSS pixels. `pad` is kept clear at the top for the bar. */
export interface Slot { w: number; h: number; pad: number }

export interface Stage {
  /** Draw every page that shows. `offset` is how far the track is scrolled, `pageWidth` one page of it. */
  draw(offset: number, pageWidth: number, slots: Slot[], clock: (page: number) => number, now: number): void;
  /** Have this page's scene ready before it is needed. */
  prepare(page: number): void;
  resize(w: number, h: number): void;
  /** Fewer pixels, for a phone that cannot keep up. False when there are none left to give. */
  ease(): boolean;
  dispose(): void;
}

export function makeStage(canvas: HTMLCanvasElement): Stage {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  let ratio = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(ratio);
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 0.94;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.localClippingEnabled = true;
  renderer.setScissorTest(true);

  const pmrem = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const surroundings: Texture = pmrem.fromScene(room, 0.04).texture;
  room.dispose();
  pmrem.dispose();

  const camera = new PerspectiveCamera(30, 1, 1, 40);
  const built = new Map<number, Built & { scene: Scene }>();
  let size = { w: 1, h: 1 };

  function sceneFor(page: number) {
    const ready = built.get(page);
    if (ready) return ready;
    const make = SCENES[page];
    if (!make) return null;
    const scene = new Scene();
    const made = make(scene);
    scene.background = new Color(made.sky);
    scene.environment = surroundings;
    scene.environmentIntensity = made.fill ?? 0.42;
    const key = new DirectionalLight(made.sun ?? '#FFF0DA', (made.power ?? 2.6) * 0.86);
    key.position.set(-3.2, 5.2, 5.4);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.radius = 5;
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.02;
    Object.assign(key.shadow.camera, { left: -3.6, right: 3.6, top: 3.6, bottom: -3.6, near: 1, far: 16 });
    scene.add(key, new AmbientLight(made.sky, 0.35));
    const entry = { ...made, scene };
    built.set(page, entry);
    made.tick(0, 0);
    renderer.compile(scene, camera);
    return entry;
  }

  return {
    prepare(page) { sceneFor(page); },
    resize(w, h) {
      size = { w, h };
      renderer.setSize(w, h);
    },
    draw(offset, pageWidth, slots, clock, now) {
      slots.forEach((slot, page) => {
        const left = page * pageWidth - offset;
        if (left >= size.w - 0.5 || left + slot.w <= 0.5 || slot.w < 1 || slot.h < 1) return;
        const entry = sceneFor(page);
        if (!entry) return;
        entry.tick(clock(page), now);

        const unit = Math.min(slot.w / PICTURE.w, (slot.h - slot.pad) / PICTURE.h);
        // A slow sway to either side: near things slide against far ones.
        const sway = Math.sin(now * 0.45) * 0.28 + clamp(left / pageWidth, -1, 1) * 1.1;
        camera.position.set(sway, EYE.y, EYE.z);
        camera.fov = (2 * Math.atan(slot.h / unit / 2 / EYE.z) * 180) / Math.PI;
        camera.aspect = slot.w / slot.h;
        camera.setViewOffset(slot.w, slot.h, -sway * unit, EYE.y * unit - slot.pad / 2, slot.w, slot.h);
        camera.updateProjectionMatrix();

        const from = Math.max(0, left);
        const to = Math.min(size.w, left + slot.w);
        renderer.setViewport(left, size.h - slot.h, slot.w, slot.h);
        renderer.setScissor(from, size.h - slot.h, to - from, slot.h);
        renderer.render(entry.scene, camera);
      });
    },
    ease() {
      if (ratio <= 1) return false;
      ratio = Math.max(1, ratio - 0.5);
      renderer.setPixelRatio(ratio);
      return true;
    },
    dispose() {
      for (const { scene } of built.values()) {
        scene.traverse((thing: Object3D) => {
          if (!(thing instanceof Mesh)) return;
          thing.geometry.dispose();
          for (const material of [thing.material].flat()) {
            material.map?.dispose?.();
            material.dispose();
          }
        });
      }
      built.clear();
      forget();
      surroundings.dispose();
      renderer.dispose();
    },
  };
}
