import { env } from '../../config/env.js';
import { executeQuoteOrder, executableQuotePrice } from '../matchEngine/quoteExecution.js';
import { createHash, randomUUID } from 'node:crypto';
import { prisma } from '../../db/prisma.js';
import { serializable } from '../../db/transaction.js';
import { Prisma } from '../../generated/prisma/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLog } from '../../utils/Audit.js';
import type { OrderCreateType } from '../../validators/order.schema.js';
import { matchOrder } from '../matchEngine/matchEngine.js';
import { marketService } from '../market/market.service.js';

export async function placeOrderService(data: OrderCreateType, requestKey: string = randomUUID()) {
  const { userId, symbol, side, type, quantity } = data;
  const key = createHash('sha256').update(`${userId}:create-order:${requestKey}`).digest('hex');
  const fingerprint = JSON.stringify({ symbol, side, type, quantity, price: data.price ?? null });
  const replay = async (client: Prisma.TransactionClient) => {
    const existing = await client.idempotencyKey.findUnique({ where: { key } });
    if (!existing) return null;
    const saved = existing.response as { fingerprint: string; orderId: string };
    if (saved.fingerprint !== fingerprint) throw new ApiError(409, 'This request key was already used for a different order.');
    return client.order.findUniqueOrThrow({ where: { id: saved.orderId } });
  };
  const existing = await replay(prisma);
  if (existing) return existing;
  await marketService.requireSymbol(symbol);
  // External data is resolved before the transaction so provider latency holds no database locks.
  const executionMode = env.PAPER_EXECUTION_MODE;
  const quote = executionMode === 'QUOTE' ? await marketService.getQuote(symbol) : null;
  const marketPrice = type === 'MARKET'
    ? quote ? executableQuotePrice(quote, symbol, side) : await marketService.getPrice(symbol)
    : null;
  if (type === 'MARKET' && !marketPrice) {
    throw new ApiError(503, 'A fresh market quote is unavailable. Please try again later.');
  }
  const price = new Prisma.Decimal(type === 'LIMIT' ? data.price! : marketPrice!);
  try {
    return await serializable(async tx => {
      const replayed = await replay(tx);
      if (replayed) return replayed;
      if (side === 'BUY') {
        const wallet = await tx.wallet.findUniqueOrThrow({ where: { userId } });
        const required = price.mul(quantity);
        if (wallet.balance.lt(required)) throw new ApiError(400, 'Insufficient available cash.');
        if (type === 'LIMIT') await tx.wallet.update({ where: { userId }, data: {
          balance: { decrement: required }, lockedBalance: { increment: required },
        } });
      } else {
        const holding = await tx.stockHolding.findUnique({ where: { userId_symbol: { userId, symbol } } });
        if (!holding || holding.quantity < quantity) throw new ApiError(400, 'Insufficient available shares.');
        await tx.stockHolding.update({ where: { id: holding.id }, data: {
          quantity: { decrement: quantity }, locked: { increment: quantity },
        } });
      }
      const order = await tx.order.create({ data: { userId, symbol, side, type, quantity, price, executionMode } });
      await auditLog(tx, userId, 'ORDER_CREATED', 'Order', order.id,
        { symbol, side, type, quantity, price: price.toString(), executionMode });
      const result = executionMode === 'QUOTE'
        ? await executeQuoteOrder(tx, order.id, quote!) : await matchOrder(tx, order.id);
      if (executionMode === 'QUOTE' && type === 'MARKET' && result.status !== 'FILLED') {
        throw new ApiError(503, 'The market quote expired before execution. Please retry.');
      }
      await tx.idempotencyKey.create({ data: { key, userId, endpoint: 'create-order',
        response: { fingerprint, orderId: order.id } } });
      return result;
    });
  } catch (error) {
    // A concurrent identical request can win the unique-key race; its committed order is the result.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const winner = await replay(prisma);
      if (winner) return winner;
    }
    throw error;
  }
}

export async function getMyOrdersService(userId: string, page = 1, status?: 'OPEN' | 'PARTIAL' | 'FILLED' | 'CANCELLED') {
  return prisma.order.findMany({ where: { userId, ...(status ? { status } : {}) },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * 50, take: 51,
    include: { buyTrades: { select: { id: true, price: true, quantity: true, executedAt: true } },
      sellTrades: { select: { id: true, price: true, quantity: true, executedAt: true } } } });
}

export async function deleteOrderByIdService(orderId: string, userId: string) {
  return serializable(async tx => {
    const order = await tx.order.findFirst({ where: { id: orderId, userId } });
    if (!order) throw new ApiError(404, 'Order not found.');
    if (order.status === 'CANCELLED') return order;
    if (order.status === 'FILLED') throw new ApiError(409, 'A filled order cannot be cancelled.');
    const remaining = order.quantity - order.filledQuantity;
    if (order.side === 'SELL') {
      await tx.stockHolding.update({ where: { userId_symbol: { userId, symbol: order.symbol } },
        data: { locked: { decrement: remaining }, quantity: { increment: remaining } } });
    } else if (order.type === 'LIMIT') {
      const released = order.price!.mul(remaining);
      await tx.wallet.update({ where: { userId }, data: {
        lockedBalance: { decrement: released }, balance: { increment: released } } });
    }
    const result = await tx.order.update({ where: { id: order.id }, data: { status: 'CANCELLED' } });
    await auditLog(tx, userId, 'ORDER_CANCELLED', 'Order', order.id, { releasedQuantity: remaining });
    return result;
  });
}

export async function getOrderBookService(symbol: string) {
  const orders = await prisma.order.findMany({ where: { symbol, executionMode: 'INTERNAL', status: { in: ['OPEN', 'PARTIAL'] } } });
  const bids = new Map<string, number>();
  const asks = new Map<string, number>();
  for (const order of orders) {
    const remaining = order.quantity - order.filledQuantity;
    if (!order.price || remaining <= 0) continue;
    const book = order.side === 'BUY' ? bids : asks;
    const price = order.price.toString();
    book.set(price, (book.get(price) ?? 0) + remaining);
  }
  const levels = (book: Map<string, number>) => [...book].map(([price, quantity]) => ({ price: Number(price), quantity }));
  return { symbol, bids: levels(bids).sort((a, b) => b.price - a.price), asks: levels(asks).sort((a, b) => a.price - b.price) };
}
