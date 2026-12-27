import { networkOf, type By, type Network } from "@/map/route/network";
import { findPath } from "@/map/route/search";
import { streetsOf } from "@/map/route/streets";
import {
  at,
  metresOf,
  ORIGIN,
  tileWith,
  UNITS_PER_METRE,
  type Street,
} from "@/map/route/testStreets";
import type { Spot } from "@/map/route/units";
import { describe, expect, it } from "vitest";

/** One tile is 1223 metres wide here. */
const SEAM = 1223;

type Metres = [east: number, south: number];

/** Looks for a way in tiles with these streets. The first tile is always there. */
function find(
  streets: Street[],
  from: Metres,
  to: Metres,
  { by = "foot" as By, tiles = [[0, 0]] } = {},
) {
  const read = tiles.map(([east, south]) =>
    streetsOf(
      tileWith(streets, east, south),
      ORIGIN.x + east!,
      ORIGIN.y + south!,
    ),
  );
  const path = findPath(networkOf(read, by), at(...from), at(...to), {
    by,
    unitsPerMetre: UNITS_PER_METRE,
  });
  return path?.map(metresOf) ?? null;
}
const lengthOf = (path: number[][] | null) =>
  path!
    .slice(1)
    .reduce(
      (sum, [x, y], i) =>
        sum + Math.hypot(x! - path![i]![0]!, y! - path![i]![1]!),
      0,
    );

/** Two streets that cross, without a point that both of them have. */
const ACROSS: Street = {
  line: [
    [100, 500],
    [900, 500],
  ],
};
const DOWN: Street = {
  line: [
    [500, 100],
    [500, 900],
  ],
};

describe("where streets meet", () => {
  it("turns at a crossing that has no point of its own", () => {
    expect(find([ACROSS, DOWN], [100, 500], [500, 900])).toEqual([
      [100, 500],
      [500, 500],
      [500, 900],
    ]);
  });

  it("starts and ends in the middle of a street, at the nearest spot", () => {
    expect(find([ACROSS], [300, 480], [700, 530])).toEqual([
      [300, 500],
      [700, 500],
    ]);
  });

  it.each([
    [3, true],
    [10, false],
  ])("a street that ends %s m before another one: %s", (gap, joined) => {
    const side: Street = {
      line: [
        [500, 500 + gap],
        [500, 900],
      ],
    };
    const path = find([ACROSS, side], [100, 500], [500, 900]);
    expect(path !== null).toBe(joined);
    // And the main street stays straight there.
    if (joined) expect(path?.[1]).toEqual([500, 500]);
  });

  it("does not turn from a bridge to the street below it", () => {
    const bridge = { ...ACROSS, about: { is_bridge: true } };
    expect(find([bridge, DOWN], [100, 500], [500, 900])).toBeNull();
    const tunnel = { ...DOWN, about: { is_tunnel: true } };
    expect(find([bridge, tunnel], [100, 500], [500, 900])).toBeNull();
    // It is reached where the bridge comes down.
    const ramp: Street = {
      line: [
        [900, 500],
        [900, 800],
        [500, 800],
      ],
    };
    expect(find([bridge, DOWN, ramp], [100, 500], [500, 900])).toEqual([
      [100, 500],
      [900, 500],
      [900, 800],
      [500, 800],
      [500, 900],
    ]);
  });

  it("a bridge and the street below it may even have a point at the same spot", () => {
    const middle = (street: Street, about = {}): Street => ({
      line: [street.line[0]!, [500, 500], street.line[1]!],
      about,
    });
    const over = middle(ACROSS, { is_bridge: true });
    expect(find([over, middle(DOWN)], [100, 500], [500, 900])).toBeNull();
    expect(
      find([middle(ACROSS), middle(DOWN)], [100, 500], [500, 900]),
    ).toHaveLength(3);
  });
});

describe("who may go where", () => {
  const block: Street[] = [
    ...[100, 500].map((south): Street => ({
      line: [
        [100, south],
        [900, south],
      ],
    })),
    ...[100, 900].map((east): Street => ({
      line: [
        [east, 100],
        [east, 500],
      ],
    })),
  ];
  const withUpper = (oneway: string) =>
    block.map((street, i) => (i ? street : { ...street, about: { oneway } }));

  it("a car goes around a one-way street, and a walker does not", () => {
    const straight = 800;
    const around = 400 + 800 + 400;
    const [west, east]: Metres[] = [
      [101, 100],
      [899, 100],
    ];
    for (const [oneway, there, back] of [
      ["no", straight, straight],
      ["yes", straight, around],
      ["-1", around, straight],
    ] as const) {
      const streets = withUpper(oneway);
      const by = "car";
      const lengths = [
        find(streets, west!, east!, { by }),
        find(streets, east!, west!, { by }),
      ].map(lengthOf);
      expect(Math.abs(lengths[0]! - there), oneway).toBeLessThan(5);
      expect(Math.abs(lengths[1]! - back), oneway).toBeLessThan(5);
      const onFoot = lengthOf(find(streets, east!, west!));
      expect(Math.abs(onFoot - straight), oneway).toBeLessThan(5);
    }
  });

  it("nobody is sent into a street that a car cannot leave again", () => {
    const deadEnd: Street = {
      line: [
        [500, 500],
        [500, 600],
      ],
      about: { oneway: "yes" },
    };
    const streets = [...block, deadEnd];
    const path = find(streets, [100, 300], [510, 590], { by: "car" });
    expect(path?.at(-1)).toEqual([510, 500]);
    expect(find(streets, [100, 300], [510, 590])?.at(-1)).toEqual([500, 590]);
  });

  it.each([
    [{ kind: "path" }, true, false],
    [{ kind: "highway" }, false, true],
    [{ kind: "minor_road", kind_detail: "pedestrian" }, true, false],
    [{ kind: "minor_road", access: "private" }, false, false],
    [{ kind: "rail" }, false, false],
    [{ kind: "ferry" }, true, true],
  ])("%o: on foot %s, by car %s", (about, foot, car) => {
    // Two streets with something between them.
    const streets: Street[] = [
      ...[100, 900].map((east): Street => ({
        line: [
          [east, 100],
          [east, 900],
        ],
      })),
      { ...ACROSS, about },
    ];
    const ways = (["foot", "car"] as const).map((by) =>
      find(streets, [100, 100], [900, 900], { by }),
    );
    expect(ways.map((way) => way !== null)).toEqual([foot, car]);
  });

  it("takes a ferry from end to end, and never gets on in the middle", () => {
    const banks: Street[] = [
      {
        line: [
          [100, 100],
          [100, 900],
        ],
      },
      {
        line: [
          [1000, 100],
          [1000, 900],
        ],
      },
      {
        line: [
          [100, 500],
          [1000, 500],
        ],
        about: { kind: "ferry" },
      },
    ];
    expect(find(banks, [100, 100], [1000, 900])).toEqual([
      [100, 100],
      [100, 500],
      [1000, 500],
      [1000, 900],
    ]);
    // 210 m from the bank, and right beside the ferry.
    expect(find(banks, [100, 100], [310, 510])?.at(-1)).toEqual([100, 510]);
  });
});

describe("two tiles", () => {
  const long: Street = {
    line: [
      [900, 500],
      [1600, 700],
    ],
  };
  const tiles = [
    [0, 0],
    [1, 0],
  ];

  it("goes on in the next one", () => {
    const path = find([long], [900, 500], [1600, 700], { tiles });
    expect(path?.at(0)).toEqual([900, 500]);
    expect(path?.at(-1)).toEqual([1600, 700]);
    expect(lengthOf(path)).toBeCloseTo(Math.hypot(700, 200), 0);
  });

  it("ends where the next one is missing", () => {
    expect(find([long], [900, 500], [1600, 700])).toBeNull();
    // Only a part of it is there, and that ends at the edge.
    expect(find([long], [900, 500], [1300, 600])?.at(-1)?.[0]).toBe(SEAM);
  });

  it("does not mix up two streets side by side, at the edge between them", () => {
    const sideBySide = (about: Street["about"] = {}): Street[] => [
      {
        line: [
          [900, 500],
          [1600, 500],
        ],
        about,
      },
      {
        line: [
          [900, 900],
          [1190, 502],
          [1300, 502],
          [1600, 900],
        ],
      },
    ];
    const across = (streets: Street[], some = tiles) =>
      find(streets, [900, 500], [900, 900], { tiles: some });
    // Both are cut at the edge, on this side of it.
    expect(across(sideBySide(), [[0, 0]])).toBeNull();
    expect(across(sideBySide())).toBeNull();
    expect(across(sideBySide({ is_bridge: true }))).toBeNull();
  });
});

describe("no way", () => {
  const apart: Street[] = [100, 900].map((south) => ({
    line: [
      [100, south],
      [900, south],
    ],
  }));

  it("between two networks that do not touch", () => {
    expect(find(apart, [100, 100], [900, 900])).toBeNull();
  });

  it("to a goal far from every street", () => {
    expect(find([ACROSS], [100, 500], [500, 750])).not.toBeNull();
    expect(find([ACROSS], [100, 500], [500, 850])).toBeNull();
  });

  it("over a river to streets that are farther than those around", () => {
    // The user stands at a street on this bank. The way over is not in the tiles.
    const river: Street[] = [500, 700].map((south) => ({
      line: [
        [100, south],
        [900, south],
      ],
    }));
    expect(find(river, [500, 505], [900, 700])).toBeNull();
    // Without that street, the one 195 m away is where they start.
    expect(find(river.slice(1), [500, 505], [900, 700])).not.toBeNull();
  });

  it("does not stop at a scrap of a street that leads nowhere", () => {
    const scrap: Street = {
      line: [
        [400, 530],
        [420, 530],
      ],
    };
    expect(find([ACROSS, scrap], [410, 535], [800, 500])).toEqual([
      [410, 500],
      [800, 500],
    ]);
  });

  it("in tiles without any street", () => {
    expect(find([], [100, 100], [900, 900])).toBeNull();
  });
});

describe("the quickest way", () => {
  /** Always the same numbers, from 0 to 1. */
  const dice = (seed: number) => () =>
    (seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0) / 2 ** 32;

  /** A town of places that are joined by chance, some of them one way. */
  function town(random: () => number): Network {
    const wide = 7;
    const x: number[] = [];
    const y: number[] = [];
    const edges: [number, number, number][] = [];
    for (let i = 0; i < wide * wide; i++) {
      x.push((i % wide) * 500 + random() * 200);
      y.push(Math.floor(i / wide) * 500 + random() * 200);
      if (i % wide && random() < 0.7) edges.push([i, i - 1, random()]);
      if (i >= wide && random() < 0.7) edges.push([i - wide, i, random()]);
    }
    return {
      x: Float64Array.from(x),
      y: Float64Array.from(y),
      from: Int32Array.from(edges, ([a]) => a),
      to: Int32Array.from(edges, ([, b]) => b),
      cost: Float64Array.from(edges, ([a, b]) =>
        Math.hypot(x[a]! - x[b]!, y[a]! - y[b]!),
      ),
      oneWay: Uint8Array.from(edges, ([, , luck]) => (luck < 0.4 ? 1 : 0)),
      ferry: new Uint8Array(edges.length),
    };
  }

  /** From everywhere to everywhere, by trying everything. */
  function everyCost({ x, from, to, cost, oneWay }: Network) {
    const best = Array.from(x, (_, i) =>
      Array.from(x, (_, j) => (i === j ? 0 : Infinity)),
    );
    from.forEach((a, i) => {
      const b = to[i]!;
      best[a]![b] = Math.min(best[a]![b]!, cost[i]!);
      if (!oneWay[i]) best[b]![a] = Math.min(best[b]![a]!, cost[i]!);
    });
    for (let k = 0; k < x.length; k++)
      for (const row of best)
        for (let j = 0; j < x.length; j++)
          row[j] = Math.min(row[j]!, row[k]! + best[k]![j]!);
    return best;
  }

  it("is as short as trying everything, in 40 towns", () => {
    let compared = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const random = dice(seed);
      const network = town(random);
      const best = everyCost(network);
      const pick = () => Math.floor(random() * network.x.length);
      for (let i = 0; i < 30; i++) {
        const [a, b] = [pick(), pick()];
        // Both have to be in one part, or the way starts at another street.
        if (a === b || best[a]![b]! + best[b]![a]! === Infinity) continue;
        const spot = (place: number): Spot => [
          network.x[place]!,
          network.y[place]!,
        ];
        const path = findPath(network, spot(a), spot(b), {
          by: "foot",
          unitsPerMetre: 1,
        })!;
        const length = lengthOf(path.map(([x, y]) => [x, y]));
        expect(length).toBeCloseTo(best[a]![b]!, 5);
        compared++;
      }
    }
    expect(compared).toBeGreaterThan(200);
  });
});
