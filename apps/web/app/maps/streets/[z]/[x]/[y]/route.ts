// Next serves the bundled Chandrapur tiles from public/ before matching this route.
// For the rest of the map, resolve the current OpenFreeMap edition on the server.
export async function GET(_request: Request, context: { params: Promise<{ z: string; x: string; y: string }> }) {
  const { z, x, y } = await context.params;
  if (!/^\d{1,2}$/.test(z) || !/^\d{1,5}$/.test(x) || !/^\d{1,5}\.pbf$/.test(y)) {
    return new Response(null, { status: 404 });
  }
  const row = y.slice(0, -4);
  if (+z < 0 || +z > 14 || +x >= 2 ** +z || +row >= 2 ** +z) return new Response(null, { status: 404 });

  try {
    const response = await fetch("https://tiles.openfreemap.org/planet", {
      next: { revalidate: 86400 }, signal: AbortSignal.timeout(8000),
    });
    if (response.ok) {
      const metadata = await response.json();
      const template = metadata.tiles?.[0];
      if (typeof template === "string" && template.startsWith("https://tiles.openfreemap.org/planet/")) {
        const url = template.replace("{z}", z).replace("{x}", x).replace("{y}", row);
        return new Response(null, { status: 307, headers: { Location: url, "Cache-Control": "public, max-age=3600" } });
      }
    }
  } catch {
    // A transient upstream failure can be retried.
  }
  return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
}
