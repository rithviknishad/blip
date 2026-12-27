/** One tile of the zoom 10 grid, such as "10/518/352". */
export type Cell = `${number}/${number}/${number}`;

export type AreaState =
  /** Asked for, in the queue. */
  | "waiting"
  /** The server is cutting it out of the planet. */
  | "cutting"
  | "ready"
  /** `error` says why. Asking again tries again. */
  | "failed";

export type AreaError = "source_unavailable" | "too_big" | "no_space";

/** A part of the world whose detail is unlocked, or on its way. */
export interface AreaRead {
  id: string;
  cell: Cell;
  /** What it is called in lists, such as "Lisbon". May be empty. */
  name: string;
  state: AreaState;
  error: AreaError | null;
  /** The size of the file. 0 until it is ready. */
  bytes: number;
  /** Below the folder of the tiles. A newer cut has another name. Null until it is ready. */
  file: string | null;
  /** Never removed by itself. At most one group of cells has it. */
  is_home: boolean;
  created_date: string;
  modified_date: string;
}

export interface AreaCreate {
  cell: Cell;
  name?: string;
}

export type AreaUpdate = Partial<Pick<AreaRead, "name" | "is_home">>;

/** What a name was taken for, on the public map. It says nothing about an area. */
export interface AreaFound {
  name: string;
  address: string;
}
