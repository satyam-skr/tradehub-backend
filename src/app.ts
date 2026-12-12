import { registerQuoteExecution } from "./modules/matchEngine/quoteExecution.js";
import Fastify from "fastify";
import cors from "@fastify/cors";
import cookie from "@fastify/cookie";
import websocket from "@fastify/websocket";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import rateLimit from "@fastify/rate-limit";
import { ZodError } from "zod";
import { Prisma } from "./generated/prisma/index.js";
import { allowedOrigins, env } from "./config/env.js";
import { ApiError } from "./utils/ApiError.js";
import authenticate from "./plugins/authenticate.js";
import authRoutes from "./modules/auth/auth.route.js";
import orderRoutes from "./modules/order/order.route.js";
import portfolioRoutes from "./modules/portfolio/portfolio.route.js";
import marketRoutes from "./modules/market/market.routes.js";
import chatbotRoutes from "./modules/chatbot/chatbot.route.js";
import { marketWs } from "./modules/market/market.ws.js";
import { basicRoutes } from "./config/basicRoutes.js";

export async function buildApp() {
  const app = Fastify({ bodyLimit: 16384, logger: env.NODE_ENV !== "test" ? {
    redact: ["req.headers.cookie", "req.headers.authorization", "res.headers.set-cookie"],
  } : false });
  app.setErrorHandler((error, req, reply) => {
    if (error instanceof ZodError) return reply.code(400).send({ success: false,
      message: "Please check the submitted fields.", errors: error.flatten().fieldErrors });
    if (error instanceof ApiError) return reply.code(error.statusCode).send({ success: false,
      message: error.message, errors: error.errors });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return reply.code(409).send({ success: false, message: "This record already exists." });
    }
    const code = typeof error === "object" && error !== null && "statusCode" in error
      && typeof error.statusCode === "number" ? error.statusCode : 500;
    if (code >= 500) req.log.error({ err: error }, "Request failed");
    return reply.code(code >= 400 && code < 500 ? code : 500).send({ success: false,
      message: code === 429 ? "Too many requests. Please try again shortly." :
        code >= 400 && code < 500 ? "Invalid request." : "The request could not be completed. Please try again." });
  });
  await app.register(cors, { origin: allowedOrigins, credentials: true,
    allowedHeaders: ["Content-Type", "X-TradeHub-Request", "Idempotency-Key"],
    methods: ["GET", "POST", "DELETE", "OPTIONS"] });
  await app.register(cookie);
  // A non-simple header plus an exact Origin allowlist prevents cross-site cookie mutations.
  app.addHook("onRequest", async req => {
    if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
      if (req.headers["x-tradehub-request"] !== "1" ||
          (req.headers.origin && !allowedOrigins.includes(req.headers.origin))) {
        throw new ApiError(403, "Request origin is not allowed.");
      }
    }
  });
  await app.register(rateLimit, { max: 180, timeWindow: "1 minute", hook: "preHandler" });
  await app.register(swagger, { openapi: { info: { title: "TradeHub Paper Trading API", version: "2.0.0" } } });
  await app.register(swaggerUi, { routePrefix: "/documentation" });
  await app.register(authenticate);
  await app.register(websocket);
  await app.register(marketWs);
  await app.register(basicRoutes);
  await app.register(authRoutes, { prefix: "/api/v1/auth" });
  await app.register(orderRoutes, { prefix: "/api/v1/order" });
  await app.register(portfolioRoutes, { prefix: "/api/v1/portfolio" });
  await app.register(marketRoutes, { prefix: "/api/v1/market" });
  await app.register(chatbotRoutes, { prefix: "/api/v1/stocky" });
  registerQuoteExecution(app);
  return app;
}
