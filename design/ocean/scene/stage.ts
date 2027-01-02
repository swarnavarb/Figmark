import { LinearSRGBColorSpace, WebGLRenderer } from 'three';
import { loadModels } from './models';
import { buildWorld, type Part, type World } from './world';

/**
 * Draws one moment of the treasure scene into two sheets, the sea and whoever
 * is nearest in it. film.mjs lays one over the other and takes the picture.
 */
let ready: Promise<{ renderer: WebGLRenderer; world: World }> | null = null;

function open() {
  ready ??= loadModels(true).then(async (models) => {
    const renderer = new WebGLRenderer({ antialias: true, alpha: true });
    renderer.outputColorSpace = LinearSRGBColorSpace;      // the shaders finish the colour themselves
    renderer.setClearColor(0, 0);
    const world = buildWorld(renderer, models);
    await world.ready();
    return { renderer, world };
  });
  return ready;
}

export async function draw(box: HTMLElement, back: HTMLCanvasElement, front: HTMLCanvasElement, clock: number, part: Part = 'all'): Promise<void> {
  const { renderer, world } = await open();
  world.frame(box.clientWidth, box.clientHeight, window.devicePixelRatio || 1);
  world.draw(clock, part, (sheet) => {
    const from = renderer.domElement, to = { back, front }[sheet];
    to.width = from.width;
    to.height = from.height;
    to.getContext('2d')?.drawImage(from, 0, 0);
  });
}
