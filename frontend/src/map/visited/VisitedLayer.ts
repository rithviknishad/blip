import { GRID, xOf, yOf } from "@/map/areas";
import { SIDE } from "@/map/visited/cells";
import type { Glow } from "@/map/visited/glow";
import { LAST_LEVEL, type Levels, PICTURE, tileAt } from "@/map/visited/levels";
import { FRAGMENT, VERTEX } from "@/map/visited/shaders";
import type { Cell } from "@/types/area/area";
import type {
  CustomLayerInterface,
  CustomRenderMethodInput,
  Map as MapLibreMap,
} from "maplibre-gl";

/** New ground lights up in this time. */
const LIGHT_UP_MS = 1200;
/** Below this zoom a cell is only a few pixels wide, so cells join to dots. */
const JOIN_BELOW = 10.4;
/** The map repeats to the left and to the right. */
const REPEATS = [-GRID, 0, GRID];

const UNIFORMS = [
  "u_matrix",
  "u_tile",
  "u_part",
  "u_fine",
  "u_rough",
  "u_between",
  "u_change",
  "u_colour",
  "u_strength",
  "u_light",
] as const;

interface Drawn {
  program: WebGLProgram;
  corners: WebGLBuffer;
  vertices: WebGLVertexArrayObject;
  /** For a tile without visited ground. */
  empty: WebGLTexture;
  /** The picture of each tile that was in view, and which ground it shows. */
  pictures: Map<Cell, { texture: WebGLTexture; version: number }>;
  at: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
}

/** Puts dots into the picture that is bound: red is now, green is before. */
function fill(gl: WebGL2RenderingContext, side: number, dots: Uint8Array) {
  const { RG, RG8, TEXTURE_2D, UNSIGNED_BYTE } = gl;
  gl.texImage2D(TEXTURE_2D, 0, RG8, side, side, 0, RG, UNSIGNED_BYTE, dots);
}

function newPicture(
  gl: WebGL2RenderingContext,
  side: number,
  dots: Uint8Array,
) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  fill(gl, side, dots);
  for (const edge of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, edge, gl.CLAMP_TO_EDGE);
  for (const size of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
    gl.texParameteri(gl.TEXTURE_2D, size, gl.LINEAR);
  return texture;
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
    throw new Error(`The visited ground: ${gl.getProgramInfoLog(program)}`);

  const vertices = gl.createVertexArray();
  const corners = gl.createBuffer();
  gl.bindVertexArray(vertices);
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  const square = new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]);
  gl.bufferData(gl.ARRAY_BUFFER, square, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  gl.activeTexture(gl.TEXTURE0);
  const empty = newPicture(gl, 1, new Uint8Array(2));
  const at = Object.fromEntries(
    UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)]),
  ) as Drawn["at"];
  return { program, corners, vertices, empty, pictures: new Map(), at };
}

const prefersStill = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The ground where I was, a little warmer than the rest, or the water, a little
 * lighter. It lies under the streets, so nothing on the map gets harder to read.
 * What a frame costs depends on the tiles in view, not on the number of cells.
 */
export class VisitedLayer implements CustomLayerInterface {
  readonly id: string;
  readonly type = "custom";
  readonly renderingMode = "2d";

  private readonly where: "land" | "water";
  private map: MapLibreMap | null = null;
  private drawn: Drawn | null = null;
  private glow: Glow | null = null;
  private now: Levels | null = null;
  private before: Levels | null = null;
  /** Counts the changes, so that old pictures are drawn again. */
  private version = 0;
  /** When the last change began. Null when it is over. */
  private since: number | null = null;
  private readonly matrix = new Float32Array(16);
  private readonly dots = new Uint8Array(PICTURE * PICTURE * 2);

  constructor(where: "land" | "water") {
    this.id = `blip-visited-${where}`;
    this.where = where;
  }

  setGlow(glow: Glow) {
    this.glow = glow;
    this.map?.triggerRepaint();
  }

  /** Where I was. New ground lights up, unless this is the first picture. */
  setVisited(visited: Levels) {
    this.before = this.now;
    this.now = visited;
    this.version++;
    this.since = this.before && !prefersStill() ? performance.now() : null;
    this.map?.triggerRepaint();
  }

  onAdd(map: MapLibreMap) {
    this.map = map;
    // When the phone took the graphics memory away, nothing was removed before.
    this.drawn = null;
  }

  onRemove(
    _map: MapLibreMap,
    context: WebGLRenderingContext | WebGL2RenderingContext,
  ) {
    const gl = context as WebGL2RenderingContext;
    if (this.drawn) {
      const { program, corners, vertices, empty, pictures } = this.drawn;
      gl.deleteProgram(program);
      gl.deleteBuffer(corners);
      gl.deleteVertexArray(vertices);
      gl.deleteTexture(empty);
      for (const { texture } of pictures.values()) gl.deleteTexture(texture);
    }
    this.drawn = null;
    this.map = null;
  }

  render(
    context: WebGLRenderingContext | WebGL2RenderingContext,
    { defaultProjectionData: { mainMatrix: m } }: CustomRenderMethodInput,
  ) {
    const { glow, map, now, before } = this;
    if (!glow || !map || !now) return;
    const gl = context as WebGL2RenderingContext;

    let change = 1;
    if (this.since !== null) {
      change = Math.min(1, (performance.now() - this.since) / LIGHT_UP_MS);
      if (change === 1) this.since = null;
      else map.triggerRepaint();
    }

    const join = Math.max(0, JOIN_BELOW - map.getZoom());
    const level = Math.min(LAST_LEVEL - 1, Math.floor(join));
    // What was deleted is still there while it fades.
    const tiles =
      change < 1 && before
        ? new Set([...now.tilesAt(level + 1), ...before.tilesAt(level + 1)])
        : now.tilesAt(level + 1);
    if (tiles.size === 0) return;

    // Counted from the middle of the view: a position on the whole Earth has
    // not enough digits for a street.
    const { lng, lat } = map.getCenter();
    const [x, y] = [xOf(lng), yOf(lat)];
    for (let i = 0; i < 4; i++) {
      this.matrix[i] = m[i]! / GRID;
      this.matrix[i + 4] = m[i + 4]! / GRID;
      this.matrix[i + 8] = m[i + 8]!;
      this.matrix[i + 12] = (m[i]! * x + m[i + 4]! * y) / GRID + m[i + 12]!;
    }

    // Not in `onAdd`: only here does MapLibre expect that we change its state.
    const drawn = (this.drawn ??= build(gl));
    const { at } = drawn;
    gl.useProgram(drawn.program);
    gl.uniformMatrix4fv(at.u_matrix, false, this.matrix);
    gl.uniform1i(at.u_fine, 0);
    gl.uniform1i(at.u_rough, 1);
    gl.uniform1f(at.u_between, Math.min(1, join - level));
    gl.uniform1f(at.u_change, change);
    gl.uniform3f(at.u_colour, ...glow.colour);
    gl.uniform1f(at.u_strength, glow[this.where]);
    gl.uniform1f(at.u_light, this.where === "water" ? 1 : 0);
    gl.bindVertexArray(drawn.vertices);
    for (const tile of tiles) this.drawTile(gl, drawn, level, tile, x, y);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(null);
  }

  /** One tile of the rougher level, as four parts with a finer picture each. */
  private drawTile(
    gl: WebGL2RenderingContext,
    drawn: Drawn,
    level: number,
    rough: Cell,
    x: number,
    y: number,
  ) {
    const [, column = 0, row = 0] = rough.split("/").map(Number);
    /** How wide a part is, in areas. */
    const wide = 2 ** level;
    for (const [east, south] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ] as const) {
      const [left, top] = [2 * column + east, 2 * row + south];
      for (const again of REPEATS) {
        const [fromX, fromY] = [left * wide - x + again, top * wide - y];
        if (!this.inView(fromX, fromY, wide)) continue;
        gl.activeTexture(gl.TEXTURE1);
        this.bindPicture(gl, drawn, level + 1, rough);
        gl.activeTexture(gl.TEXTURE0);
        this.bindPicture(gl, drawn, level, tileAt(level, left, top));
        gl.uniform3f(drawn.at.u_tile, fromX, fromY, wide);
        const half = SIDE / 2;
        gl.uniform3f(drawn.at.u_part, east * half, south * half, half);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
  }

  /** The picture of a tile, made when it is first in view. */
  private bindPicture(
    gl: WebGL2RenderingContext,
    { pictures, empty }: Drawn,
    level: number,
    tile: Cell,
  ) {
    const { now, before, dots, version } = this;
    const picture = pictures.get(tile);
    if (!picture && ![now, before].some((all) => all?.tilesAt(level).has(tile)))
      return void gl.bindTexture(gl.TEXTURE_2D, empty);
    if (picture) gl.bindTexture(gl.TEXTURE_2D, picture.texture);
    if (picture?.version === version) return;
    dots.fill(0);
    now?.draw(tile, dots, 0);
    before?.draw(tile, dots, 1);
    if (picture) {
      fill(gl, PICTURE, dots);
      picture.version = version;
    } else
      pictures.set(tile, { texture: newPicture(gl, PICTURE, dots), version });
  }

  /** Whether some of a square may be on the screen. */
  private inView(left: number, top: number, wide: number) {
    const m = this.matrix;
    let [west, east, north, south] = [0, 0, 0, 0];
    for (let corner = 0; corner < 4; corner++) {
      const x = left + (corner & 1) * wide;
      const y = top + (corner >> 1) * wide;
      const across = m[0]! * x + m[4]! * y + m[12]!;
      const up = m[1]! * x + m[5]! * y + m[13]!;
      const far = m[3]! * x + m[7]! * y + m[15]!;
      if (across < -far) west++;
      if (across > far) east++;
      if (up > far) north++;
      if (up < -far) south++;
    }
    // All four corners past the same edge.
    return west < 4 && east < 4 && north < 4 && south < 4;
  }
}
