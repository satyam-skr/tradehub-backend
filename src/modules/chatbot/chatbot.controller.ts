import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { ApiResponse } from "../../utils/ApiResponse.js";
import { sendMessageService } from "./chatbot.service.js";
export async function chatController(req: FastifyRequest) {
  const { userMessage } = z.object({ userMessage: z.string().trim().min(1).max(2000) }).parse(req.body);
  return new ApiResponse(200, { chatbotResponse: await sendMessageService(userMessage) });
}
