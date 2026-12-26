import { MockDb } from "@/mocks/db";
import { createHandlers } from "@/mocks/handlers";
import { setupServer } from "msw/node";

/** The mock server for vitest. It starts fresh for every test. */
export const db = new MockDb();
export const server = setupServer(...createHandlers(db));
