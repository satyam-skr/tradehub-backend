import type { FastifyPluginAsync } from "fastify";
import fp from "fastify-plugin";
import { prisma } from "../db/prisma.js";
import { ApiError } from "../utils/ApiError.js";
import { hashToken, sessionCookie } from "../modules/auth/session.js";
const authenticate: FastifyPluginAsync = async app => {
  app.decorate("authenticate", async req => {
    const token = req.cookies[sessionCookie];
    if (!token || !/^[a-f0-9]{64}$/.test(token)) throw new ApiError(401, "Please sign in.");
    const session = await prisma.session.findUnique({
      where: { tokenHash: hashToken(token) }, include: { user: { select: { id: true, email: true } } },
    });
    if (!session || session.expiresAt <= new Date()) throw new ApiError(401, "Your session has expired. Please sign in.");
    req.user = { userId: session.user.id, email: session.user.email };
    req.sessionId = session.id;
  });
};
export default fp(authenticate);
