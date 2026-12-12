import type { FastifyInstance } from 'fastify';
import { Prisma } from '../../generated/prisma/index.js';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import { serializable } from '../../db/transaction.js';
import { auditLog } from '../../utils/Audit.js';
import { marketService, type Quote } from '../market/market.service.js';
import { settleBuyer, settleSeller } from './settlement.js';

/** Recheck age inside the transaction: a quote may expire while waiting for a lock/retry. */
export function executableQuotePrice(quote: Quote, symbol: string, side: 'BUY' | 'SELL') {
  const age = quote.asOf ? Date.now() - Date.parse(quote.asOf) : NaN;
  if (quote.symbol !== symbol || quote.status !== 'fresh' || !Number.isFinite(age)
    || age < -5000 || age > env.QUOTE_MAX_AGE_MS || !quote.bid || !quote.ask) return null;
  try {
    const bid = new Prisma.Decimal(quote.bid);
    const ask = new Prisma.Decimal(quote.ask);
    if (!bid.isFinite() || !ask.isFinite() || bid.lte(0) || ask.lt(bid)) return null;
    return side === 'BUY' ? ask : bid;
  } catch { return null; }
}

/** Full-size simulated fills at bid/ask; no real counterparty or exchange order is created. */
export async function executeQuoteOrder(tx: Prisma.TransactionClient, orderId: string, quote: Quote) {
  const order = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
  if (order.executionMode !== 'QUOTE' || !['OPEN', 'PARTIAL'].includes(order.status)) return order;
  const price = executableQuotePrice(quote, order.symbol, order.side);
  if (!price || (order.type === 'LIMIT' && (order.side === 'BUY' ? price.gt(order.price!) : price.lt(order.price!)))) return order;
  const quantity = order.quantity - order.filledQuantity;
  if (order.side === 'BUY') await settleBuyer(tx, order, price, quantity);
  else await settleSeller(tx, order, price, quantity);
  const result = await tx.order.update({ where: { id: order.id }, data: { filledQuantity: order.quantity, status: 'FILLED' } });
  const trade = await tx.trade.create({ data: {
    executionMode: 'QUOTE', buyOrderId: order.side === 'BUY' ? order.id : null,
    sellOrderId: order.side === 'SELL' ? order.id : null, symbol: order.symbol, price, quantity,
    quoteAsOf: new Date(quote.asOf!), quoteSource: quote.source,
  } });
  await auditLog(tx, order.userId, 'ORDER_FILL', 'Trade', trade.id, {
    orderId: order.id, executionMode: 'QUOTE', symbol: order.symbol, side: order.side,
    price: price.toString(), quantity, quoteAsOf: quote.asOf, quoteSource: quote.source,
  });
  return result;
}

// Bounded keyset batches continue across ticks so an old non-executable order cannot starve newer orders.
export async function processPendingQuoteOrders(onError: (error: unknown, orderId: string) => void, afterId?: string) {
  const orders = await prisma.order.findMany({ where: { executionMode: 'QUOTE',
    status: { in: ['OPEN', 'PARTIAL'] }, ...(afterId ? { id: { gt: afterId } } : {}) },
    select: { id: true, symbol: true }, orderBy: { id: 'asc' }, take: 100 });
  for (const order of orders) {
    try {
      const quote = await marketService.getQuote(order.symbol);
      await serializable(tx => executeQuoteOrder(tx, order.id, quote));
    } catch (error) { onError(error, order.id); }
  }
  return orders.length === 100 ? orders[orders.length - 1]!.id : undefined;
}

export function registerQuoteExecution(app: FastifyInstance) {
  let timer: ReturnType<typeof setInterval> | undefined;
  let running: Promise<void> | undefined;
  let cursor: string | undefined;
  const tick = () => {
    if (running) return;
    running = processPendingQuoteOrders((err, orderId) => app.log.error({ err, orderId }, 'Quote execution failed'), cursor)
      .then(next => { cursor = next; })
      .catch(err => { app.log.error({ err }, 'Quote execution scan failed'); })
      .finally(() => { running = undefined; });
  };
  app.addHook('onListen', async () => { tick(); timer = setInterval(tick, 5000); timer.unref(); });
  app.addHook('onClose', async () => { clearInterval(timer); await running; });
}
