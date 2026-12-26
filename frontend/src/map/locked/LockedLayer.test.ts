import { cellRect, type Rect } from "@/map/areas";
import { LockedLayer } from "@/map/locked/LockedLayer";
import type { Look } from "@/map/locked/look";
import { MOST } from "@/map/locked/shaders";
import type { CustomRenderMethodInput, Map as MapLibreMap } from "maplibre-gl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const LOOK: Look = {
  mist: [0.1, 0.2, 0.3],
  density: 0.8,
  densityFar: 0.5,
  light: [0.4, 0.5, 0.6],
  marks: [1, 1, 1],
  far: [0.7, 0.8, 0.9],
};
const WEST = cellRect("10/542/361");
const EAST = cellRect("10/543/361");

/** Notes the last value of each uniform, and how often anything was called. */
function fakeGl() {
  const uniforms: Record<string, unknown> = {};
  const calls: Record<string, number> = {};
  const special: Record<string, unknown> = {
    drawingBufferHeight: 1600,
    getUniformLocation: (_program: unknown, name: string) => name,
    getProgramParameter: () => true,
  };
  const gl = new Proxy({} as Record<string, unknown>, {
    get(_target, name: string) {
      if (name in special) return special[name];
      if (name === name.toUpperCase()) return name;
      return (at?: unknown, ...values: unknown[]) => {
        calls[name] = (calls[name] ?? 0) + 1;
        if (name.startsWith("uniform")) {
          const value = values.at(-1);
          uniforms[String(at)] = ArrayBuffer.isView(value)
            ? Array.from(value as Float32Array)
            : values.length > 1
              ? values
              : value;
        }
        return {};
      };
    },
  });
  return { gl: gl as unknown as WebGL2RenderingContext, uniforms, calls };
}

/** A map that looks straight down at a spot of the grid. */
function fakeMap(x: number, y: number, zoom: number) {
  const size = 512 * 2 ** zoom;
  // From 0 to 1 on the Earth to the screen of 400 by 800 pixels.
  const [sx, sy] = [(2 * size) / 400, (-2 * size) / 800];
  // prettier-ignore
  const mainMatrix = [
    sx, 0, 0, 0,
    0, sy, 0, 0,
    0, 0, 1, 0,
    (-sx * x) / 1024, (-sy * y) / 1024, 0, 1,
  ];
  const handlers = new Set<() => void>();
  const map = {
    triggerRepaint: vi.fn(),
    getZoom: () => zoom,
    getPixelRatio: () => 2,
    getBounds: () => ({
      getWest: () => 10.6,
      getSouth: () => 46.6,
      getEast: () => 10.7,
      getNorth: () => 46.7,
    }),
    on: (_name: string, handler: () => void) => handlers.add(handler),
    off: (_name: string, handler: () => void) => handlers.delete(handler),
  };
  return {
    map: map as unknown as MapLibreMap,
    repaints: map.triggerRepaint,
    handlers,
    input: {
      defaultProjectionData: { mainMatrix },
    } as unknown as CustomRenderMethodInput,
  };
}

function start(rects: readonly Rect[], zoom = 13) {
  const { gl, uniforms, calls } = fakeGl();
  const { map, repaints, handlers, input } = fakeMap(542.25, 361.75, zoom);
  const layer = new LockedLayer();
  layer.setLook(LOOK);
  layer.setOpen(rects);
  layer.onAdd(map);
  const draw = () => {
    repaints.mockClear();
    layer.render(gl, input);
    return repaints.mock.calls.length > 0;
  };
  return { layer, map, gl, uniforms, calls, handlers, draw };
}

beforeEach(() => vi.useFakeTimers({ toFake: ["performance", "setTimeout"] }));
afterEach(() => vi.unstubAllGlobals());

describe("LockedLayer", () => {
  it("draws, and then rests until something changes", () => {
    const { draw, calls, uniforms } = start([WEST]);
    expect(draw()).toBe(false);
    expect(calls.drawArrays).toBe(1);
    expect(uniforms.u_change).toBe(1);
    // The areas and the colours go to the graphics card once.
    const { uniform4fv, uniform3f } = calls;
    draw();
    draw();
    expect(calls.uniform4fv).toBe(uniform4fv);
    expect(calls.uniform3f).toBe(uniform3f);
    expect(calls.drawArrays).toBe(3);
    vi.advanceTimersByTime(5000);
    expect(calls.drawArrays).toBe(3);
  });

  it("counts from the cell in the middle, so that streets do not tremble", () => {
    const { draw, uniforms } = start([WEST]);
    draw();
    expect(uniforms.u_base).toEqual([542, 361]);
    const [x, y] = uniforms.u_middle as [number, number];
    expect(x).toBeCloseTo(0.25);
    expect(y).toBeCloseTo(0.75);
    // At zoom 13 a cell is 4096 pixels wide.
    expect(uniforms.u_pixel).toBeCloseTo(1 / 4096);
    // A spot half a screen to the right lands at the right edge.
    const m = uniforms.u_matrix as number[];
    expect(m[0]! * (200 / 4096) + m[12]!).toBeCloseTo(1);
    expect(m[5]! * (400 / 4096) + m[13]!).toBeCloseTo(-1);
  });

  it("counts from the corner of the world when it is seen from far away", () => {
    const { draw, uniforms } = start([WEST], 3);
    draw();
    expect(uniforms.u_base).toEqual([0, 0]);
    expect((uniforms.u_middle as number[])[0]).toBeCloseTo(542.25);
    expect(uniforms.u_density).toBe(LOOK.densityFar);
  });

  it("clears a new area in 900 ms", () => {
    const { layer, draw, uniforms } = start([WEST]);
    draw();
    layer.setOpen([[542, 361, 544, 362]]);
    expect(draw()).toBe(true);
    expect(uniforms.u_change).toBe(0);
    expect((uniforms.u_before as number[]).slice(0, 4)).toEqual([
      542.5, 361.5, 0.5, 0.5,
    ]);
    expect((uniforms.u_now as number[]).slice(0, 4)).toEqual([
      543, 361.5, 1, 0.5,
    ]);
    vi.advanceTimersByTime(450);
    expect(draw()).toBe(true);
    expect(uniforms.u_change).toBeCloseTo(0.5);
    vi.advanceTimersByTime(450);
    expect(draw()).toBe(false);
    expect(uniforms.u_change).toBe(1);
  });

  it("clears at once with reduced motion", () => {
    const { layer, draw, uniforms } = start([WEST]);
    draw();
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    layer.setOpen([WEST, EAST]);
    layer.setAsked([WEST]);
    expect(draw()).toBe(false);
    expect(uniforms.u_change).toBe(1);
    vi.advanceTimersByTime(5000);
    expect(draw()).toBe(false);
  });

  it("asks for frames for a cell that waits, but only when it is in view", () => {
    const { layer, map, draw, uniforms } = start([]);
    draw();
    layer.setAsked([WEST]);
    draw();
    expect(uniforms.u_counts).toEqual([0, 0, 1]);
    vi.advanceTimersByTime(50);
    expect(map.triggerRepaint).toHaveBeenCalledTimes(1);
    layer.setAsked([cellRect("10/1/1")]);
    vi.advanceTimersByTime(50);
    draw();
    vi.advanceTimersByTime(500);
    expect(map.triggerRepaint).not.toHaveBeenCalled();
  });

  it("draws at most 64 rectangles", () => {
    const many = Array.from({ length: 80 }, (_, i): Rect => [i, 0, i + 1, 1]);
    const { draw, uniforms } = start(many);
    draw();
    expect(uniforms.u_counts).toEqual([MOST, 0, 0]);
    expect(uniforms.u_now).toHaveLength(MOST * 4);
  });

  it("starts anew when the phone has taken the graphics memory away", () => {
    const { layer, map, draw } = start([WEST]);
    draw();
    // MapLibre throws its style away then, without a word to the layer.
    const { gl, calls, uniforms } = fakeGl();
    layer.onAdd(map);
    layer.render(gl, fakeMap(542.5, 361.5, 13).input);
    expect(calls.linkProgram).toBe(1);
    expect(uniforms.u_counts).toEqual([1, 0, 0]);
  });

  it("gives everything back when it goes, and can come again", () => {
    const { layer, map, gl, calls, handlers, draw } = start([WEST]);
    draw();
    layer.onRemove(map, gl);
    expect(handlers.size).toBe(0);
    for (const name of ["Program", "Buffer", "Texture", "VertexArray"])
      expect(calls[`delete${name}`]).toBe(1);
    expect(() => layer.setOpen([EAST])).not.toThrow();
    const again = fakeGl();
    layer.onAdd(map);
    layer.render(again.gl, fakeMap(542.5, 361.5, 13).input);
    expect(again.calls.drawArrays).toBe(1);
    expect(again.uniforms.u_mist).toEqual(LOOK.mist);
  });
});
