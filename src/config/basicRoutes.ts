import type { FastifyInstance } from "fastify";
import { prisma } from "../db/prisma.js";
export async function basicRoutes(app: FastifyInstance) {
  app.get("/health", async () => ({ status: "ok", mode: "paper" }));
  app.get("/ready", async (_req, reply) => {
    try { await prisma.$queryRaw`SELECT 1`; return { status: "ready" }; }
    catch { return reply.code(503).send({ status: "unavailable" }); }
  });
}
