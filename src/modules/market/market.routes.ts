import { env } from "../../config/env.js";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { marketService } from "./market.service.js";
import { ApiResponse } from "../../utils/ApiResponse.js";
const symbolParams = z.object({ symbol: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9.-]{0,9}$/) });
export default async function marketRoutes(app: FastifyInstance) {
  app.get("/execution", async () => new ApiResponse(200, { executionMode: env.PAPER_EXECUTION_MODE }));
  app.get("/instruments", async () => new ApiResponse(200, { instruments: await marketService.instruments(), currency: "USD" }));
  app.get("/quotes", async () => {
    const instruments = await marketService.instruments();
    const quotes = await Promise.all(instruments.map(stock => marketService.getQuote(stock.symbol)));
    return new ApiResponse(200, { quotes });
  });
  app.get("/prices", async () => marketService.getPrices((await marketService.instruments()).map(stock => stock.symbol)));
  app.get("/price/:symbol", async req => {
    const { symbol } = symbolParams.parse(req.params);
    await marketService.requireSymbol(symbol);
    return { price: await marketService.getPrice(symbol) };
  });
  app.get("/candles/:symbol", async req => {
    const { symbol } = symbolParams.parse(req.params);
    const { range } = z.object({ range: z.enum(["1D", "1W", "1M"]).default("1D") }).parse(req.query);
    await marketService.requireSymbol(symbol);
    return new ApiResponse(200, { candles: await marketService.getCandles(symbol, range), range });
  });
}
