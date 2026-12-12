import type { FastifyInstance } from "fastify";
import { placeOrder, getMyOrders, deleteOrderById, getOrderBook } from "./order.controller.js";
export default async function orderRoutes(app: FastifyInstance) {
  const secured = { onRequest: [app.authenticate], schema: { tags: ["Orders"] } };
  app.post("/create", secured, placeOrder);
  app.get("/", secured, getMyOrders);
  app.delete("/:orderId", secured, deleteOrderById);
  app.get("/orderbook/:ticker", getOrderBook);
}
