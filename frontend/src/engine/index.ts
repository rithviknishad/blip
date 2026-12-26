import type {
  DerivedStatus,
  DerivedWorld,
  DeriveStatusInput,
  DeriveWorldInput,
} from "@/engine/types";

export type * from "@/engine/types";

/** The status of one mission. Predecessors must already be derived. */
export function deriveStatus(_input: DeriveStatusInput): DerivedStatus {
  throw new Error("not implemented: packet 1A");
}

/** The status of every mission, with predecessors resolved in order. */
export function deriveWorld(_input: DeriveWorldInput): DerivedWorld {
  throw new Error("not implemented: packet 1A");
}
