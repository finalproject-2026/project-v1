import { afterEach, expect, it, vi } from "vitest";
import { buildApp } from "../src/app";
import { createNarrator } from "../src/catalog/narration";
import type { SpotCatalog } from "../src/catalog/store";

const source = { label: "Test source", url: null, verifiedAt: "2026-01-01" };
const catalog: SpotCatalog = {
  async listNearby() { return []; },
  async listSpots() { return []; },
  async getSpot(id) {
    if (id !== "test-spot") return null;
    return {
      id, name: "Test spot", coordinates: { latitude: 0, longitude: 0 }, coordinateKind: "site",
      category: null, facts: [], photos: [], stations: [],
      story: [{ text: "First.", source }, { text: "Second.", source }],
    };
  },
};

const path = "/api/v1/spots/test-spot";
const audioPath = path + "/narration";
const recording = () => new Response("test audio", { headers: { "content-type": "audio/mpeg" } });

afterEach(() => { vi.unstubAllGlobals(); });

it("uses the device voice when ElevenLabs is unconfigured", async () => {
  const app = buildApp(catalog);
  try {
    expect((await app.inject(path)).json().narrationEnabled).toBe(false);
    expect((await app.inject(audioPath)).statusCode).toBe(503);
  } finally {
    await app.close();
  }
});

it("narrates only published text, shares requests and keeps the provider key private", async () => {
  const request = vi.fn(async () => recording());
  vi.stubGlobal("fetch", request);
  const narrate = createNarrator("test-key", "test-voice");
  const app = buildApp(catalog, undefined, undefined, narrate);
  try {
    const detail = await app.inject(path);
    expect(detail.json().narrationEnabled).toBe(true);
    expect(detail.body).not.toContain("test-key");
    expect((await app.inject("/api/v1/spots/INVALID/narration")).statusCode).toBe(400);
    expect((await app.inject("/api/v1/spots/missing/narration")).statusCode).toBe(404);
    expect(request).not.toHaveBeenCalled();
    const [first, second] = await Promise.all([app.inject(audioPath + "?text=ignored"), app.inject(audioPath)]);
    expect(first.headers["content-type"]).toBe("audio/mpeg");
    expect(second.body).toBe("test audio");
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      new URL("https://api.elevenlabs.io/v1/text-to-speech/test-voice?output_format=mp3_44100_128"),
      expect.objectContaining({
        method: "POST", headers: expect.objectContaining({ "xi-api-key": "test-key" }),
        body: JSON.stringify({ text: "First.\n\nSecond.", model_id: "eleven_multilingual_v2" }),
      }),
    );
    await narrate("Updated story.");
    expect(request).toHaveBeenCalledTimes(2);
  } finally {
    await app.close();
  }
});

it("hides provider errors and retries after a failed generation", async () => {
  const request = vi.fn().mockResolvedValueOnce(new Response("private error", { status: 401 }))
    .mockResolvedValueOnce(recording());
  vi.stubGlobal("fetch", request);
  const app = buildApp(catalog, undefined, undefined, createNarrator("test-key"));
  try {
    const failed = await app.inject(audioPath);
    expect(failed.statusCode).toBe(502);
    expect(failed.body).not.toContain("private error");
    expect((await app.inject(audioPath)).body).toBe("test audio");
  } finally {
    await app.close();
  }
});
