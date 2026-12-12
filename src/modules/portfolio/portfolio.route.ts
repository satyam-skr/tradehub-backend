import type { FastifyInstance } from "fastify";
import { getPortfolio } from "./portfolio.controller.js";
export default async function portfolioRoutes(app: FastifyInstance) {
  app.get("/", { onRequest: [app.authenticate], schema: { tags: ["Portfolio"] } }, getPortfolio);
}
