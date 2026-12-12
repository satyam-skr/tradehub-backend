import { createHash, randomBytes } from "node:crypto";
import type { FastifyReply } from "fastify";
import { prisma } from "../../db/prisma.js";
import { env } from "../../config/env.js";

export const sessionCookie = "tradehub_session";
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const cookieOptions = {
  httpOnly: true, secure: env.NODE_ENV === "production", sameSite: "strict" as const, path: "/",
};
export async function createSession(userId: string, reply: FastifyReply) {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + env.SESSION_DAYS * 86400000);
  await prisma.$transaction([
    prisma.session.deleteMany({ where: { userId, expiresAt: { lt: new Date() } } }),
    prisma.session.create({ data: { userId, tokenHash: hashToken(token), expiresAt } }),
  ]);
  reply.clearCookie("accessToken", { path: "/" });
  reply.setCookie(sessionCookie, token, { ...cookieOptions, expires: expiresAt });
}
