import type { FastifyInstance } from "fastify";
import { createUser, loginUser } from "./auth.controller.js";
import { prisma } from "../../db/prisma.js";
import { ApiResponse } from "../../utils/ApiResponse.js";
import { cookieOptions, hashToken, sessionCookie } from "./session.js";
export default async function authRoutes(app: FastifyInstance) {
  const options = { config: { rateLimit: { max: 10, timeWindow: "1 minute" } }, schema: { tags: ["Authentication"] } };
  app.post("/signup", options, createUser);
  app.post("/login", options, loginUser);
  app.get("/me", { onRequest: [app.authenticate] }, async req => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user.userId },
      select: { id: true, email: true, createdAt: true } });
    return new ApiResponse(200, { user });
  });
  app.post("/logout", async (req, reply) => {
    const token = req.cookies[sessionCookie];
    if (token) await prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
    reply.clearCookie(sessionCookie, cookieOptions);
    reply.clearCookie("accessToken", { path: "/" });
    return new ApiResponse(200, {}, "Signed out");
  });
}
