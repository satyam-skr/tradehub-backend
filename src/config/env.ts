import dotenv from "dotenv";
import { z } from "zod";

dotenv.config({ quiet: true });
const optionalSecret = z.string().default("");
export const env = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PAPER_EXECUTION_MODE: z.enum(["INTERNAL", "QUOTE"]).default("INTERNAL"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  HOST: z.string().default("127.0.0.1"),
  DATABASE_URL: z.string().url(),
  FRONTEND_ORIGINS: z.string().default("http://localhost:3000,http://127.0.0.1:3000"),
  SESSION_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  GEMINI_API_KEY: optionalSecret,
  GEMINI_MODEL: z.string().default("gemini-2.5-flash"),
  ALPACA_API_KEY: optionalSecret,
  ALPACA_SECRET_KEY: optionalSecret,
  ALPACA_BASE_URL: z.string().url().default("https://data.alpaca.markets"),
  ALPACA_FEED: z.enum(["iex", "sip"]).default("iex"),
  QUOTE_MAX_AGE_MS: z.coerce.number().int().min(1000).max(300000).default(60000),
}).parse(process.env);
export const allowedOrigins = env.FRONTEND_ORIGINS.split(",").map(value => value.trim());
