/** A key for one agent over MCP. The key itself is shown once. */
export interface TokenRead {
  id: string;
  name: string;
  /** The visible start of the key, to tell keys apart. */
  prefix: string;
  /** May look, and not change anything. */
  read_only: boolean;
  last_used_at: string | null;
  created_date: string;
}

export interface TokenCreate {
  name: string;
  read_only?: boolean;
}

/** The answer to a new key, and the only time that it is told. */
export interface TokenCreated extends TokenRead {
  token: string;
}
