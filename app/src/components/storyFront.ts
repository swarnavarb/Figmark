/**
 * Whoever swims in front of the cards, while the rest of the film is behind
 * them.
 *
 * Under the part of the film that shows, each of its pictures carries the
 * swimmer twice, side by side: in colour, and as the shape of them, white on
 * black (design/stories/cut.py). Put together here the two are the swimmer on
 * nothing at all, on a sheet only as big as they are, which goes along with
 * them by hops. It is one film, so there is one thing to decode and the two can
 * never be out of step; and nothing is drawn but what the film itself has just
 * shown, so it stops when the film does.
 */
export interface Front {
  /** The sheet, in the film's pixels: three of them to two of the page's. */
  wide: number;
  tall: number;
  /** The rows of the film that are for showing, over the ones that are for this. */
  under: number;
  /** Pictures a second. */
  rate: number;
  /** For each picture, where the sheet's top left is, from the middle of the band's foot; or nobody is about. */
  way: ([number, number] | null)[];
}

/** How long before a picture is due to start looking out for it. */
const EARLY_MS = 22;

const CORNERS = `attribute vec2 at; varying vec2 on; void main() { on = vec2(at.x, 1.0 - at.y); gl_Position = vec4(at * 2.0 - 1.0, 0.0, 1.0); }`;
// The colours come multiplied by the shape already. What the film's squeezing leaves of the black round them is taken off.
const TOGETHER = `precision mediump float; varying vec2 on; uniform sampler2D film; uniform vec4 place;
void main() {
  vec2 from = place.xy + on * place.zw;
  float shape = smoothstep(0.03, 0.97, texture2D(film, vec2(from.x + place.z, from.y)).g);
  gl_FragColor = vec4(min(texture2D(film, from).rgb, vec3(shape)), shape);
}`;

/**
 * Starts it, over `box`, for as long as the film in `video` goes on.
 * @param seen told once they are there to be seen, and if they are ever lost again.
 * @returns what ends it; null where a browser cannot do it.
 */
export function inFront(video: HTMLVideoElement, box: HTMLElement, front: Front, seen: (there: boolean) => void): (() => void) | null {
  if (!('requestVideoFrameCallback' in video)) return null;
  const sheet = document.createElement('canvas');
  sheet.width = front.wide;
  sheet.height = front.tall;
  const gl = sheet.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const made = gl.createProgram()!;
  for (const [kind, text] of [[gl.VERTEX_SHADER, CORNERS], [gl.FRAGMENT_SHADER, TOGETHER]] as const) {
    const part = gl.createShader(kind)!;
    gl.shaderSource(part, text);
    gl.compileShader(part);
    gl.attachShader(made, part);
  }
  gl.linkProgram(made);
  if (!gl.getProgramParameter(made, gl.LINK_STATUS)) return null;
  gl.useProgram(made);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(made, 'at');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const [what, how] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]] as const) gl.texParameteri(gl.TEXTURE_2D, what, how);
  const place = gl.getUniformLocation(made, 'place');

  sheet.className = 'storyfront__sheet';
  sheet.style.width = `${front.wide / 1.5}px`;
  sheet.style.height = `${front.tall / 1.5}px`;
  sheet.style.visibility = 'hidden';
  box.append(sheet);

  let next = 0, nap = 0, lost = false, there = false;
  const about = (at: [number, number] | null | undefined) => at && at[0] / 1.5 < box.clientWidth / 2 && (at[0] + front.wide) / 1.5 > -box.clientWidth / 2;
  // Waiting to be told of the next picture costs the page a round of its own sixty times a second.
  // So it is asked just before one is due, and not at all while there is nobody to draw.
  const ask = () => { next = video.requestVideoFrameCallback(show); };
  const show: VideoFrameRequestCallback = (_, { mediaTime, width, height }) => {
    if (lost) return;
    const { way, rate, wide, tall, under } = front;
    const now = Math.min(Math.round(mediaTime * rate), way.length - 1), at = way[now];
    if (about(at)) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
      gl.uniform4f(place, (width / 2 - wide) / width, under / height, wide / width, tall / height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      sheet.style.transform = `translate(${at![0] / 1.5}px, ${at![1] / 1.5}px)`;
    }
    // Nobody about, or they are past the edge of this screen.
    sheet.style.visibility = about(at) ? '' : 'hidden';
    if (!there) { there = true; seen(true); }
    let wait = 1;
    while (wait < rate && !about(way[(now + wait) % way.length])) wait += 1;
    nap = window.setTimeout(ask, (wait * 1000) / rate - EARLY_MS);
  };
  ask();
  // A phone short of room may take the drawing surface back.
  sheet.addEventListener('webglcontextlost', () => { lost = true; sheet.remove(); seen(false); });
  return () => {
    window.clearTimeout(nap);
    video.cancelVideoFrameCallback(next);
    lost = true;
    sheet.remove();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    seen(false);
  };
}
