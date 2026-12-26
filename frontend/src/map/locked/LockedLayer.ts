import { GRID, rectOf, type Rect } from "@/map/areas";
import { overlaps } from "@/map/ground";
import { CLOUD_SIZE, cloudPicture } from "@/map/locked/clouds";
import type { Look } from "@/map/locked/look";
import { FRAGMENT, MOST, MOST_ASKED, VERTEX } from "@/map/locked/shaders";
import type {
  CustomLayerInterface,
  CustomRenderMethodInput,
  Map as MapLibreMap,
} from "maplibre-gl";

/** Unlocking clears the ground in this time. */
const CLEAR_MS = 900;
const PULSE_MS = 2600;
/** A soft light does not need every frame of the screen. */
const PULSE_STEP_MS = 40;
/** The ground is drawn up to so many heights of the screen from the middle. */
const REACH = 48;
/** Closer than this, positions are counted from the cell in the middle. */
const CLOSE = 12;
/** Pixels between two survey marks, at least. Finer ones come in between. */
const MARKS_APART = 64;

const UNIFORMS = [
  "u_matrix",
  "u_reach",
  "u_middle",
  "u_base",
  "u_pixel",
  "u_raster",
  "u_between",
  "u_height",
  "u_change",
  "u_pulse",
  "u_now",
  "u_before",
  "u_asked",
  "u_counts",
  "u_mist",
  "u_density",
  "u_light",
  "u_marks",
  "u_far",
  "u_clouds",
] as const;

/** Rectangles as the shader reads them: the middle, and half the size. */
class Rects {
  readonly values: Float32Array;
  private readonly most: number;
  count = 0;

  constructor(most: number) {
    this.most = most;
    this.values = new Float32Array(most * 4);
  }

  set(rects: readonly Rect[]) {
    this.count = Math.min(rects.length, this.most);
    for (let i = 0; i < this.count; i++) {
      const [left, top, right, bottom] = rects[i]!;
      this.values[i * 4] = (left + right) / 2;
      this.values[i * 4 + 1] = (top + bottom) / 2;
      this.values[i * 4 + 2] = (right - left) / 2;
      this.values[i * 4 + 3] = (bottom - top) / 2;
    }
  }
}

interface Drawn {
  program: WebGLProgram;
  corners: WebGLBuffer;
  vertices: WebGLVertexArrayObject;
  clouds: WebGLTexture;
  at: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
}

function build(gl: WebGL2RenderingContext): Drawn {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader); // goes with the program
  }
  gl.bindAttribLocation(program, 0, "a_corner");
  gl.linkProgram(program);
  // A context that was lost links nothing, and that is no mistake of ours.
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost())
    throw new Error(`The locked ground: ${gl.getProgramInfoLog(program)}`);

  const vertices = gl.createVertexArray();
  const corners = gl.createBuffer();
  gl.bindVertexArray(vertices);
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  const square = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
  gl.bufferData(gl.ARRAY_BUFFER, square, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  const clouds = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, clouds);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RG8,
    CLOUD_SIZE,
    CLOUD_SIZE,
    0,
    gl.RG,
    gl.UNSIGNED_BYTE,
    cloudPicture(),
  );
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MIN_FILTER,
    gl.LINEAR_MIPMAP_LINEAR,
  );

  const at = Object.fromEntries(
    UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)]),
  ) as Drawn["at"];
  return { program, corners, vertices, clouds, at };
}

const prefersStill = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Mist over all ground that is not unlocked. It is drawn with each frame of the
 * map, so `render` makes no new objects, and it asks for a frame only while
 * something clears or waits.
 */
export class LockedLayer implements CustomLayerInterface {
  readonly id = "blip-locked";
  readonly type = "custom";
  readonly renderingMode = "2d";

  private map: MapLibreMap | null = null;
  private drawn: Drawn | null = null;
  private look: Look | null = null;
  private readonly now = new Rects(MOST);
  private readonly before = new Rects(MOST);
  private readonly asked = new Rects(MOST_ASKED);
  private askedRects: readonly Rect[] = [];
  private readonly counts = new Int32Array(3);
  private readonly matrix = new Float32Array(16);
  /** Something for the shader has changed since the last frame. */
  private stale = true;
  /** When the last change began. Null when it is over. */
  private since: number | null = null;
  private everDrawn = false;
  private pulses = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  setLook(look: Look) {
    this.look = look;
    this.changed();
  }

  /** What is unlocked now. The mist clears, unless this is the first picture. */
  setOpen(rects: readonly Rect[]) {
    this.before.values.set(this.now.values);
    this.before.count = this.now.count;
    this.now.set(rects);
    this.since = this.everDrawn && !prefersStill() ? performance.now() : null;
    this.changed();
  }

  /** What waits for its detail. */
  setAsked(rects: readonly Rect[]) {
    this.askedRects = rects;
    this.asked.set(rects);
    this.findAsked();
    this.changed();
  }

  onAdd(map: MapLibreMap) {
    this.map = map;
    // When the phone took the graphics memory away, nothing was removed before.
    this.forget();
    map.on("moveend", this.findAsked);
    this.findAsked();
  }

  onRemove(
    map: MapLibreMap,
    gl: WebGLRenderingContext | WebGL2RenderingContext,
  ) {
    if (this.drawn) {
      const { program, corners, vertices, clouds } = this.drawn;
      gl.deleteProgram(program);
      gl.deleteBuffer(corners);
      gl.deleteTexture(clouds);
      (gl as WebGL2RenderingContext).deleteVertexArray(vertices);
    }
    this.forget();
    map.off("moveend", this.findAsked);
    this.map = null;
  }

  private forget() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.drawn = null;
    this.stale = true;
  }

  private changed() {
    this.stale = true;
    this.map?.triggerRepaint();
  }

  private readonly repaint = () => {
    this.timer = undefined;
    this.map?.triggerRepaint();
  };

  /** Ground that waits somewhere else on Earth needs no frames. */
  private readonly findAsked = () => {
    if (!this.map) return;
    const bounds = this.map.getBounds();
    const view = rectOf({
      west: bounds.getWest(),
      south: bounds.getSouth(),
      east: bounds.getEast(),
      north: bounds.getNorth(),
    });
    this.pulses =
      !prefersStill() && this.askedRects.some((rect) => overlaps(rect, view));
  };

  render(
    context: WebGLRenderingContext | WebGL2RenderingContext,
    { defaultProjectionData: { mainMatrix: m } }: CustomRenderMethodInput,
  ) {
    const { look, map } = this;
    if (!look || !map) return;
    const gl = context as WebGL2RenderingContext;
    // Not in `onAdd`: only here does MapLibre expect that we change its state.
    const drawn = (this.drawn ??= build(gl));
    const { at } = drawn;
    const time = performance.now();
    const zoom = map.getZoom();
    const height = gl.drawingBufferHeight / map.getPixelRatio();

    // The spot of the ground in the middle of the screen, from 0 to 1: the two
    // numbers for which the matrix gives 0 to the right and 0 up.
    const by = m[0] * m[5] - m[4] * m[1];
    const x = (m[4] * m[13] - m[5] * m[12]) / by;
    const y = (m[1] * m[12] - m[0] * m[13]) / by;
    // The same matrix, for cells that are counted from there.
    for (let i = 0; i < 4; i++) {
      this.matrix[i] = m[i]! / GRID;
      this.matrix[i + 4] = m[i + 4]! / GRID;
      this.matrix[i + 8] = m[i + 8]!;
      this.matrix[i + 12] = m[i]! * x + m[i + 4]! * y + m[i + 12]!;
    }
    const base = zoom < CLOSE ? 0 : 1;
    const baseX = base * Math.floor(x * GRID);
    const baseY = base * Math.floor(y * GRID);
    const pixel = GRID / (512 * 2 ** zoom);
    const raster = Math.log2(1 / (pixel * MARKS_APART));
    const coarse = Math.floor(raster);

    let change = 1;
    if (this.since !== null) {
      change = Math.min(1, (time - this.since) / CLEAR_MS);
      if (change === 1) this.since = null;
      else map.triggerRepaint();
    }

    gl.useProgram(drawn.program);
    gl.uniformMatrix4fv(at.u_matrix, false, this.matrix);
    gl.uniform1f(at.u_reach, REACH * height * pixel);
    gl.uniform2f(at.u_middle, x * GRID - baseX, y * GRID - baseY);
    gl.uniform2f(at.u_base, baseX, baseY);
    gl.uniform1f(at.u_pixel, pixel);
    gl.uniform1f(at.u_raster, 2 ** coarse);
    gl.uniform1f(at.u_between, raster - coarse);
    gl.uniform1f(at.u_height, height * pixel);
    gl.uniform1f(at.u_change, change);
    const near = Math.min(1, Math.max(0, (zoom - 3) / 5));
    const { density, densityFar } = look;
    gl.uniform1f(at.u_density, densityFar + (density - densityFar) * near);
    const turn = (time % PULSE_MS) / PULSE_MS;
    gl.uniform1f(at.u_pulse, 0.5 - 0.5 * Math.cos(turn * 2 * Math.PI));
    if (this.stale) {
      this.stale = false;
      this.counts[0] = this.now.count;
      this.counts[1] = this.before.count;
      this.counts[2] = this.asked.count;
      gl.uniform4fv(at.u_now, this.now.values);
      gl.uniform4fv(at.u_before, this.before.values);
      gl.uniform4fv(at.u_asked, this.asked.values);
      gl.uniform3iv(at.u_counts, this.counts);
      gl.uniform3f(at.u_mist, ...look.mist);
      gl.uniform3f(at.u_light, ...look.light);
      gl.uniform3f(at.u_marks, ...look.marks);
      gl.uniform3f(at.u_far, ...look.far);
      gl.uniform1i(at.u_clouds, 0);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, drawn.clouds);
    gl.bindVertexArray(drawn.vertices);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    this.everDrawn = true;

    if (this.pulses && this.timer === undefined)
      this.timer = setTimeout(this.repaint, PULSE_STEP_MS);
  }
}
