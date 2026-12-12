import { Prisma, type Order } from '../../generated/prisma/index.js';

export async function settleBuyer(tx: Prisma.TransactionClient, order: Order, price: Prisma.Decimal, quantity: number) {
  const cost = price.mul(quantity);
  const reservation = order.type === 'LIMIT' ? order.price!.mul(quantity) : new Prisma.Decimal(0);
  await tx.wallet.update({ where: { userId: order.userId }, data: order.type === 'LIMIT'
    ? { lockedBalance: { decrement: reservation }, balance: { increment: reservation.sub(cost) } }
    : { balance: { decrement: cost } } });
  const key = { userId: order.userId, symbol: order.symbol };
  const holding = await tx.stockHolding.findUnique({ where: { userId_symbol: key } });
  const owned = holding ? holding.quantity + holding.locked : 0;
  const average = holding ? holding.avgPrice.mul(owned).add(cost).div(owned + quantity) : price;
  await tx.stockHolding.upsert({ where: { userId_symbol: key },
    create: { ...key, quantity, avgPrice: average },
    update: { quantity: { increment: quantity }, avgPrice: average } });
}

export async function settleSeller(tx: Prisma.TransactionClient, order: Order, price: Prisma.Decimal, quantity: number) {
  await tx.wallet.update({ where: { userId: order.userId }, data: { balance: { increment: price.mul(quantity) } } });
  await tx.stockHolding.update({ where: { userId_symbol: { userId: order.userId, symbol: order.symbol } },
    data: { locked: { decrement: quantity } } });
}
