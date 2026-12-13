import Fastify from "fastify";
import type { HealthResponse } from "@guide/shared";
import { nearbyQuerySchema, spotIdSchema } from "@guide/shared/catalog";
import type { SpotCatalog } from "./catalog/store";
import { planInputSchema } from "@guide/shared/planner";
import type { PlanningCatalog } from "./planner/catalog";
import { schedule, type Selector } from "./planner/schedule";

export function buildApp(
  catalog?: SpotCatalog,
  planning?: () => Promise<PlanningCatalog>,
  select?: Selector,
  narrate?: (text: string) => Promise<Buffer>,
) {
  const app = Fastify();
  app.get("/api/v1/health", async (): Promise<HealthResponse> => ({ status: "ok" }));

  app.get("/api/v1/spots", async (_request, reply) => {
    if (!catalog) return reply.code(503).send({ error: "Spot catalog is unavailable." });
    return { spots: await catalog.listSpots() };
  });

  app.get("/api/v1/nearby", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const origin = nearbyQuerySchema.safeParse(request.query);
    if (!origin.success) return reply.code(400).send({ error: "Enter a valid latitude and longitude." });
    if (!catalog) return reply.code(503).send({ error: "Spot catalog is unavailable." });
    return { spots: await catalog.listNearby(origin.data) };
  });

  app.get<{ Params: { id: string } }>("/api/v1/spots/:id", async (request, reply) => {
    const id = spotIdSchema.safeParse(request.params.id);
    if (!id.success) return reply.code(400).send({ error: "Invalid spot ID." });
    if (!catalog) return reply.code(503).send({ error: "Spot catalog is unavailable." });
    const spot = await catalog.getSpot(id.data);
    if (!spot) return reply.code(404).send({ error: "Spot not found." });
    return { ...spot, narrationEnabled: !!narrate };
  });

  app.get<{ Params: { id: string } }>("/api/v1/spots/:id/narration", { exposeHeadRoute: false }, async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const id = spotIdSchema.safeParse(request.params.id);
    if (!id.success) return reply.code(400).send({ error: "Invalid spot ID." });
    if (!catalog || !narrate) return reply.code(503).send({ error: "Narration unavailable." });
    const spot = await catalog.getSpot(id.data);
    const text = spot?.story.map(block => block.text).join("\n\n");
    if (!text?.trim()) return reply.code(404).send({ error: "Story not found." });
    try {
      const audio = await narrate(text);
      return reply.type("audio/mpeg").send(audio);
    } catch {
      return reply.code(502).send({ error: "Narration unavailable." });
    }
  });

  app.get("/api/v1/plan/options", async (_request, reply) => {
    if (!planning) return reply.code(503).send({ error: "Planner unavailable." });
    return (await planning()).options;
  });

  app.post("/api/v1/plan", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const parsed = planInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0].message });
    if (!planning) return reply.code(503).send({ error: "Planner unavailable." });
    const data = await planning();
    const { originId } = parsed.data;
    if ((originId || data.options.origins.length) && !data.options.origins.some(p => p.id === originId)) {
      return reply.code(400).send({ error: "Choose a verified starting point." });
    }
    return schedule(data, parsed.data, select);
  });

  return app;
}
