const defaultVoice = "JBFqnCBsd6RMkjVDRZzb";
const maxCachedStories = 12;

export function createNarrator(apiKey: string, voiceId = defaultVoice) {
  const url = new URL("https://api.elevenlabs.io/v1/text-to-speech/" + encodeURIComponent(voiceId));
  url.searchParams.set("output_format", "mp3_44100_128");
  const recordings = new Map<string, Promise<Buffer>>();

  async function synthesize(text: string) {
    const response = await fetch(url, {
      method: "POST",
      headers: { "xi-api-key": apiKey, "Content-Type": "application/json", Accept: "audio/mpeg" },
      body: JSON.stringify({ text, model_id: "eleven_multilingual_v2" }),
      signal: AbortSignal.timeout(25_000),
      redirect: "error",
    });
    if (!response.ok || !response.headers.get("content-type")?.startsWith("audio/")) {
      await response.body?.cancel();
      throw new Error("Narration unavailable.");
    }
    const audio = Buffer.from(await response.arrayBuffer());
    if (!audio.length) throw new Error("Empty narration.");
    return audio;
  }

  return async function narrate(text: string) {
    // Share pending requests and reuse the audio until the published story changes.
    const cached = recordings.get(text);
    if (cached) return cached;
    if (recordings.size >= maxCachedStories) {
      const oldest = recordings.keys().next();
      if (!oldest.done) recordings.delete(oldest.value);
    }
    const pending = synthesize(text);
    recordings.set(text, pending);
    try {
      return await pending;
    } catch (error) {
      if (recordings.get(text) === pending) recordings.delete(text);
      throw error;
    }
  };
}
