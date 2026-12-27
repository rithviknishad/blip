import { GRID, latitudeOf, longitudeOf } from "@/map/areas";
import { NOWHERE, SIDE, visit, type Spot } from "@/map/visited/cells";
import type { Glow } from "@/map/visited/glow";
import { Levels } from "@/map/visited/levels";
import { VisitedLayer } from "@/map/visited/VisitedLayer";
import type { Cell } from "@/types/area/area";
import type { CustomRenderMethodInput, Map as MapLibreMap } from "maplibre-gl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const GLOW: Glow = { colour: [0.1, 0.2, 0.3], land: 0.4, water: 0.05 };
const HOME: Cell = "10/728/483";
/** In the middle of an area, so that no neighbour shows it. */
const inside = (area: Cell): Spot => [area, 64 * SIDE + 64];
const levels = (...spots: Spot[]) => new Levels(visit(NOWHERE, spots).visited);

/** Notes the values of each uniform since the last frame, and all calls. */
function fakeGl() {
  const uniforms: Record<string, unknown[]> = {};
  const calls: Record<string, number> = {};
  const special: Record<string, unknown> = {
    getUniformLocation: (_program: unknown, name: string) => name,
    getProgramParameter: () => true,
  };
  const gl = new Proxy({} as Record<string, unknown>, {
    get(_target, name: string) {
      if (name in special) return special[name];
      if (name === name.toUpperCase()) return name;
      return (at?: unknown, ...values: unknown[]) => {
        calls[name] = (calls[name] ?? 0) + 1;
        if (name.startsWith("uniform"))
          (uniforms[String(at)] ??= []).push(
            values.length > 1 ? values : values[0],
          );
        return {};
      };
    },
  });
  return { gl: gl as unknown as WebGL2RenderingContext, uniforms, calls };
}

/** A map of 400 by 800 pixels that looks straight down at a spot of the grid. */
function fakeMap(x: number, y: number, zoom: number) {
  const size = 512 * 2 ** zoom;
  const [sx, sy] = [(2 * size) / 400, (-2 * size) / 800];
  // prettier-ignore
  const mainMatrix = [
    sx, 0, 0, 0,
    0, sy, 0, 0,
    0, 0, 1, 0,
    (-sx * x) / GRID, (-sy * y) / GRID, 0, 1,
  ];
  const triggerRepaint = vi.fn();
  const map = {
    triggerRepaint,
    getZoom: () => zoom,
    getCenter: () => ({ lng: longitudeOf(x), lat: latitudeOf(y) }),
  } as unknown as MapLibreMap;
  const input = {
    defaultProjectionData: { mainMatrix },
  } as unknown as CustomRenderMethodInput;
  return { map, input, triggerRepaint };
}

function start(
  visited: Levels | null,
  { x = 728.5, y = 483.5, zoom = 13, where = "land" as "land" | "water" } = {},
) {
  const { gl, uniforms, calls } = fakeGl();
  const { map, input, triggerRepaint } = fakeMap(x, y, zoom);
  const layer = new VisitedLayer(where);
  layer.setGlow(GLOW);
  if (visited) layer.setVisited(visited);
  layer.onAdd(map);
  /** Draws a frame. Says how many pieces it had, and if it wants another one. */
  const draw = () => {
    triggerRepaint.mockClear();
    const before = calls.drawArrays ?? 0;
    for (const name of Object.keys(uniforms)) delete uniforms[name];
    layer.render(gl, input);
    return {
      pieces: (calls.drawArrays ?? 0) - before,
      goesOn: triggerRepaint.mock.calls.length > 0,
    };
  };
  return { layer, map, gl, uniforms, calls, draw };
}

beforeEach(() => vi.useFakeTimers({ toFake: ["performance"] }));
afterEach(() => vi.unstubAllGlobals());

describe("VisitedLayer", () => {
  it("draws nothing before it knows anything, and nothing where I never was", () => {
    expect(start(null).draw().pieces).toBe(0);
    const { draw, calls } = start(levels());
    expect(draw()).toEqual({ pieces: 0, goesOn: false });
    expect(calls.createProgram).toBeUndefined();
  });

  it("draws the area in view, and then rests", () => {
    const { draw, uniforms, calls } = start(levels(inside(HOME)));
    expect(draw()).toEqual({ pieces: 1, goesOn: false });
    // Its corner is half an area to the left of the middle, and half above.
    const [[left, top, wide]] = uniforms.u_tile as [number[]];
    expect(left).toBeCloseTo(-0.5);
    expect(top).toBeCloseTo(-0.5);
    expect(wide).toBe(1);
    // 728 and 483 are the left lower quarter of 9/364/241.
    expect(uniforms.u_part).toEqual([[0, SIDE / 2, SIDE / 2]]);
    expect(uniforms.u_between).toEqual([0]);
    expect(uniforms.u_change).toEqual([1]);
    // The pictures are made once: this one, the rougher one, and an empty one.
    expect(calls.texImage2D).toBe(3);
    draw();
    draw();
    expect(calls.texImage2D).toBe(3);
  });

  it("counts from the middle of the view, so that streets do not tremble", () => {
    const { draw, uniforms } = start(levels(inside(HOME)), { zoom: 18 });
    draw();
    const [, m] = uniforms.u_matrix![0] as [boolean, Float32Array];
    // At zoom 18 an area is 131,072 pixels wide, and half the screen is 200.
    expect(m[0]! * (200 / 131_072) + m[12]!).toBeCloseTo(1, 4);
    expect(m[5]! * (400 / 131_072) + m[13]!).toBeCloseTo(-1, 4);
  });

  it("costs nothing for ground that is out of view", () => {
    const far = Array.from({ length: 300 }, (_, i) =>
      inside(`10/${100 + i}/200`),
    );
    const { draw, calls } = start(levels(...far, inside(HOME)));
    expect(draw().pieces).toBe(1);
    expect(calls.texImage2D).toBe(3);
  });

  it("adds light to water, and covers land", () => {
    const land = start(levels(inside(HOME)));
    land.draw();
    expect(land.uniforms.u_strength).toEqual([GLOW.land]);
    expect(land.uniforms.u_light).toEqual([0]);
    const water = start(levels(inside(HOME)), { where: "water" });
    water.draw();
    expect(water.uniforms.u_strength).toEqual([GLOW.water]);
    expect(water.uniforms.u_light).toEqual([1]);
    expect(water.uniforms.u_colour).toEqual([GLOW.colour]);
    expect(water.layer.id).not.toBe(land.layer.id);
  });

  it("joins cells when they get small, without a step", () => {
    const from = (zoom: number) => {
      const { draw, uniforms } = start(levels(inside(HOME)), { zoom });
      draw();
      const [[, , wide]] = uniforms.u_tile as [number[]];
      return [wide, uniforms.u_between![0]];
    };
    expect(from(10.4)).toEqual([1, 0]);
    const [wide, between] = from(9.401) as [number, number];
    expect(wide).toBe(1);
    expect(between).toBeCloseTo(0.999);
    // One level further, with a width of two areas, it begins again.
    expect(from(9.399)[0]).toBe(2);
    expect(from(9.399)[1]).toBeCloseTo(0.001);
    // As far out as the map goes.
    expect(from(1)).toEqual([SIDE / 2, 1]);
  });

  it("goes on over the date line", () => {
    // The first area of the grid, seen from the last one.
    const { draw, uniforms } = start(levels(inside("10/0/512")), {
      x: 1023.5,
      y: 512.5,
      zoom: 9.4,
    });
    expect(draw().pieces).toBe(1);
    expect((uniforms.u_tile as number[][])[0]![0]).toBeCloseTo(0.5);
  });

  it("lights up new ground in 1.2 seconds", () => {
    const { layer, draw, uniforms, calls } = start(levels(inside(HOME)));
    draw();
    layer.setVisited(levels(inside(HOME), [HOME, 5]));
    expect(draw().goesOn).toBe(true);
    expect(uniforms.u_change).toEqual([0]);
    // The two pictures were filled again, and none was added.
    expect(calls.texImage2D).toBe(5);
    expect(calls.createTexture).toBe(3);
    vi.advanceTimersByTime(600);
    expect(draw().goesOn).toBe(true);
    expect(uniforms.u_change![0]).toBeCloseTo(0.5);
    vi.advanceTimersByTime(600);
    expect(draw().goesOn).toBe(false);
    expect(uniforms.u_change).toEqual([1]);
    expect(calls.texImage2D).toBe(5);
  });

  it("fades out what was deleted", () => {
    const { layer, draw } = start(levels(inside(HOME)));
    draw();
    layer.setVisited(levels());
    expect(draw()).toEqual({ pieces: 1, goesOn: true });
    vi.advanceTimersByTime(1200);
    expect(draw()).toEqual({ pieces: 0, goesOn: false });
  });

  it("changes at once with reduced motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const { layer, draw, uniforms } = start(levels(inside(HOME)));
    draw();
    layer.setVisited(levels(inside(HOME), [HOME, 5]));
    expect(draw().goesOn).toBe(false);
    expect(uniforms.u_change).toEqual([1]);
  });

  it("starts anew when the phone has taken the graphics memory away", () => {
    const { layer, map, draw } = start(levels(inside(HOME)));
    draw();
    // MapLibre throws its style away then, without a word to the layer.
    const again = fakeGl();
    layer.onAdd(map);
    layer.render(again.gl, fakeMap(728.5, 483.5, 13).input);
    expect(again.calls.linkProgram).toBe(1);
    expect(again.calls.texImage2D).toBe(3);
    expect(again.calls.drawArrays).toBe(1);
  });

  it("gives everything back when it goes", () => {
    const { layer, map, gl, calls, draw } = start(levels(inside(HOME)));
    draw();
    layer.onRemove(map, gl);
    for (const name of ["Program", "Buffer", "VertexArray"])
      expect(calls[`delete${name}`]).toBe(1);
    expect(calls.deleteTexture).toBe(calls.createTexture);
    expect(() => layer.setVisited(levels())).not.toThrow();
  });
});
