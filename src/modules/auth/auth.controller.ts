import type { FastifyRequest, FastifyReply } from "fastify";
import { signupSchema, loginSchema } from "../../validators/auth.schema.js";
import { createUserService, loginUserService } from "./auth.service.js";
import { createSession } from "./session.js";
import { ApiResponse } from "../../utils/ApiResponse.js";
export async function createUser(req: FastifyRequest, reply: FastifyReply) {
  const user = await createUserService(signupSchema.parse(req.body));
  await createSession(user.id, reply);
  return reply.code(201).send(new ApiResponse(201, { user }, "Account created"));
}
export async function loginUser(req: FastifyRequest, reply: FastifyReply) {
  const user = await loginUserService(loginSchema.parse(req.body));
  await createSession(user.id, reply);
  return new ApiResponse(200, { user }, "Signed in");
}
