import { GoogleGenAI } from "@google/genai";
import { env } from "../../config/env.js";
import { SYSTEM_PROMPT } from "./chatbot.prompt.js";
import { ApiError } from "../../utils/ApiError.js";
export async function sendMessageService(userMessage: string) {
  if (!env.GEMINI_API_KEY) throw new ApiError(503, "Stocky is not configured. Trading remains available.");
  const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY, httpOptions: { timeout: 20000 } });
  try {
    const response = await ai.models.generateContent({ model: env.GEMINI_MODEL, contents: userMessage,
      config: { systemInstruction: SYSTEM_PROMPT + " You have no live market or account access. Do not claim to know current prices or the user's holdings. This platform is paper trading with virtual USD.", maxOutputTokens: 800 } });
    if (!response.text) throw new Error("Empty provider response");
    return response.text;
  } catch { throw new ApiError(503, "Stocky is temporarily unavailable. Please try again later."); }
}
