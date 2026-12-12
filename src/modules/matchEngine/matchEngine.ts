import { Prisma } from '../../generated/prisma/index.js';
import { serializable } from '../../db/transaction.js';
import { settleBuyer, settleSeller } from './settlement.js';
import { auditLog } from '../../utils/Audit.js';

/** Internal paper exchange: resting order price, then price/time/id priority. */
export async function matchOrder(tx: Prisma.TransactionClient, orderId: string) {
  const incoming = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
  if (incoming.executionMode !== 'INTERNAL' || !['OPEN', 'PARTIAL'].includes(incoming.status)) return incoming;
  const buying = incoming.side === 'BUY';
  const candidates = await tx.order.findMany({
    where: {
      executionMode: 'INTERNAL', symbol: incoming.symbol, side: buying ? 'SELL' : 'BUY', userId: { not: incoming.userId },
      status: { in: ['OPEN', 'PARTIAL'] },
      price: incoming.type === 'LIMIT'
        ? buying ? { lte: incoming.price! } : { gte: incoming.price! }
        : { not: null },
    },
    orderBy: [{ price: buying ? 'asc' : 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
  });
  let remaining = incoming.quantity - incoming.filledQuantity;
  for (const resting of candidates) {
    if (remaining === 0) break;
    const price = resting.price;
    if (!price || price.lte(0)) continue;
    const buy = buying ? incoming : resting;
    const sell = buying ? resting : incoming;
    let quantity = Math.min(remaining, resting.quantity - resting.filledQuantity);
    if (buy.type === 'MARKET') {
      const wallet = await tx.wallet.findUniqueOrThrow({ where: { userId: buy.userId } });
      quantity = Math.min(quantity, wallet.balance.div(price).floor().toNumber());
    }
    if (quantity <= 0) continue;
    await settleBuyer(tx, buy, price, quantity);
    await settleSeller(tx, sell, price, quantity);
    await tx.order.update({ where: { id: incoming.id }, data: {
      filledQuantity: { increment: quantity }, status: quantity === remaining ? 'FILLED' : 'PARTIAL',
    } });
    await tx.order.update({ where: { id: resting.id }, data: {
      filledQuantity: { increment: quantity },
      status: quantity === resting.quantity - resting.filledQuantity ? 'FILLED' : 'PARTIAL',
    } });
    const trade = await tx.trade.create({ data: { buyOrderId: buy.id, sellOrderId: sell.id,
      symbol: incoming.symbol, price, quantity } });
    for (const order of [buy, sell]) await auditLog(tx, order.userId, 'ORDER_FILL', 'Trade', trade.id,
      { orderId: order.id, symbol: incoming.symbol, side: order.side, price: price.toString(), quantity });
    remaining -= quantity;
  }
  return tx.order.findUniqueOrThrow({ where: { id: orderId } });
}

// Kept for the review diagnostics; normal creation passes its transaction directly to matchOrder.
export const matchBuyOrder = (id: string) => serializable(tx => matchOrder(tx, id));
