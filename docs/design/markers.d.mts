export type MarkerKind = "main" | "chore" | "exploration" | "suggestion";
export type MarkerState =
  | "available"
  | "upcoming"
  | "active"
  | "locked"
  | "overdue"
  | "missed"
  | "done";
export declare const KINDS: Record<MarkerKind, string>;
export declare const STATES: readonly MarkerState[];
export declare function markerSvg(options: {
  kind: MarkerKind;
  state: MarkerState;
  letter?: string;
  size?: number;
  title?: string;
}): string;
