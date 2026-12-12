import type { FastifyInstance } from "fastify";
import { chatController } from "./chatbot.controller.js";
export default async function chatbotRoutes(app: FastifyInstance) {
  app.post("/chat", { onRequest: [app.authenticate], config: { rateLimit: {
    max: 5, timeWindow: "1 minute", keyGenerator: req => req.user?.userId ?? req.ip,
  } }, schema: { tags: ["Assistant"] } }, chatController);
}
