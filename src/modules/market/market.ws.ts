import type { FastifyInstance } from "fastify";
import type { WebSocket } from "ws";
import { prisma } from "../../db/prisma.js";
import { marketService } from "./market.service.js";
export async function marketWs(app: FastifyInstance) {
  const clients = new Set<WebSocket>();
  let busy = false;
  app.get("/ws/market", { websocket: true }, connection => {
    clients.add(connection);
    connection.on("error", () => clients.delete(connection));
    connection.on("close", () => clients.delete(connection));
  });
  const timer = setInterval(async () => {
    if (busy || clients.size === 0) return;
    busy = true;
    try {
      const stocks = await prisma.stock.findMany({ select: { symbol: true } });
      const prices = await marketService.getPrices(stocks.map(stock => stock.symbol));
      const data = JSON.stringify({ type: "PRICE_UPDATE", prices });
      for (const client of clients) {
        if (client.bufferedAmount > 1024 * 1024) { client.close(1013, "Slow connection"); continue; }
        if (client.readyState === 1) client.send(data);
      }
    } catch (err) { app.log.warn({ err }, "Market broadcast unavailable"); }
    finally { busy = false; }
  }, 5000);
  timer.unref();
  app.addHook("onClose", async () => {
    clearInterval(timer);
    for (const client of clients) client.close(1001, "Server shutting down");
    clients.clear();
  });
}
