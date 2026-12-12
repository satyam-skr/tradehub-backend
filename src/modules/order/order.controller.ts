import type { FastifyRequest, FastifyReply } from "fastify";
import { z } from "zod";
import { placeOrderSchema } from "../../validators/order.schema.js";
import { ApiResponse } from "../../utils/ApiResponse.js";
import { placeOrderService, getMyOrdersService, deleteOrderByIdService, getOrderBookService } from "./order.service.js";
export async function placeOrder(req: FastifyRequest, reply: FastifyReply) {
  const data = placeOrderSchema.parse(req.body);
  const key = z.string().uuid().parse(req.headers["idempotency-key"]);
  const order = await placeOrderService({ ...data, userId: req.user.userId, filledQuantity: 0, status: "OPEN" }, key);
  return reply.code(201).send(new ApiResponse(201, { order }, "Order submitted"));
}
export async function getMyOrders(req: FastifyRequest) {
  const query = z.object({ page: z.coerce.number().int().min(1).max(10000).default(1),
    status: z.enum(["OPEN", "PARTIAL", "FILLED", "CANCELLED"]).optional() }).parse(req.query);
  const orders = await getMyOrdersService(req.user.userId, query.page, query.status);
  return new ApiResponse(200, { orders: orders.slice(0, 50), page: query.page, hasMore: orders.length > 50 });
}
export async function deleteOrderById(req: FastifyRequest) {
  const { orderId } = z.object({ orderId: z.string().uuid() }).parse(req.params);
  await deleteOrderByIdService(orderId, req.user.userId);
  return new ApiResponse(200, {}, "Order cancelled");
}
export async function getOrderBook(req: FastifyRequest) {
  const { ticker } = z.object({ ticker: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9.-]{0,9}$/) }).parse(req.params);
  return new ApiResponse(200, { orderBook: await getOrderBookService(ticker) });
}
