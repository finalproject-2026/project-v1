import { expect, it } from "vitest";
import { healthResponseSchema } from "@guide/shared";
import { buildApp } from "../src/app";

it("serves the shared health response without needing a catalog", async () => {
  const app = buildApp();
  try {
    const response = await app.inject({ method: "GET", url: "/api/v1/health" });
    expect(response.statusCode).toBe(200);
    expect(healthResponseSchema.parse(response.json())).toEqual({ status: "ok" });
  } finally {
    await app.close();
  }
});
