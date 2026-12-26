import { loadSpeechToText } from "@/voice/providers";
import { ElevenLabsSpeechToText } from "@/voice/providers/elevenlabs";
import { FakeSpeechToText } from "@/voice/providers/fake";
import { VoiceError } from "@/voice/types";
import { join } from "node:path";
import { build } from "vite";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllEnvs());

describe("loadSpeechToText", () => {
  it("gives the adapter that the session names", async () => {
    expect(await loadSpeechToText("elevenlabs")).toBeInstanceOf(
      ElevenLabsSpeechToText,
    );
    expect(await loadSpeechToText("fake")).toBeInstanceOf(FakeSpeechToText);
  });

  it.each(["other", "", "constructor"])("refuses %j", async (name) => {
    await expect(loadSpeechToText(name)).rejects.toEqual(
      new VoiceError("provider"),
    );
  });
});

describe("the build", () => {
  /** The code of a build, in files that load at once and files that load later. */
  async function filesWith(mock: string) {
    vi.stubEnv("NODE_ENV", "production");
    const src = join(import.meta.dirname, "../..");
    const result = await build({
      configFile: false,
      root: join(src, ".."),
      logLevel: "silent",
      resolve: { alias: { "@": src } },
      define: { "import.meta.env.VITE_MOCK": JSON.stringify(mock) },
      worker: { format: "es" },
      build: {
        write: false,
        lib: {
          entry: import.meta.filename.replace(".test", ""),
          formats: ["es"],
        },
      },
    });
    const [{ output }] = result as Extract<typeof result, unknown[]>;
    const chunks = output.filter((file) => file.type === "chunk");
    const first = new Set(
      chunks.flatMap((c) => (c.isEntry ? [c.fileName, ...c.imports] : [])),
    );
    const code = (atOnce: boolean) =>
      chunks
        .filter(({ fileName }) => first.has(fileName) === atOnce)
        .map((chunk) => chunk.code);
    return { atOnce: code(true).join(), later: code(false) };
  }

  it("has each vendor in a file that does not load at once", async () => {
    const { atOnce, later } = await filesWith("");
    const address = "wss://api.elevenlabs.io";
    expect(atOnce).toContain("elevenlabs");
    expect(atOnce).not.toContain(address);
    expect(later.filter((code) => code.includes(address))).toHaveLength(1);
  });

  it("has the fake with the mock server only", async () => {
    const real = await filesWith("");
    expect(real.atOnce + real.later.join()).not.toContain("blip.mock.");
    const mock = await filesWith("1");
    expect(mock.atOnce).not.toContain("blip.mock.");
    expect(mock.later.join()).toContain("blip.mock.voice");
  });
});
