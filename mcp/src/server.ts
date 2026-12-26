/** Starts the server with the settings of its environment. */
import { createApp } from "./app.ts";

const {
  BLIP_API_URL = "http://api:8000",
  BLIP_API_HOST = "blip-api",
  PORT = "3000",
  VERSION = "dev",
} = process.env;

const app = createApp({
  api: { url: BLIP_API_URL, host: BLIP_API_HOST },
  version: VERSION,
  note: (tool, outcome, ms) => console.log(`${tool} ${outcome} ${ms}ms`),
});

app.listen(Number(PORT), () =>
  console.log(`Blip's MCP server on port ${PORT}`),
);

for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, () => {
    app.close(() => process.exit(0));
    app.closeIdleConnections();
  });
