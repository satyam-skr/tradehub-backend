import { prisma } from "../../db/prisma.js";
import { Prisma } from "../../generated/prisma/index.js";
import { marketService } from "../market/market.service.js";
import { ApiError } from "../../utils/ApiError.js";
export async function getPortfolioService(userId: string) {
  const [wallet, positions] = await prisma.$transaction([
    prisma.wallet.findUnique({ where: { userId } }),
    prisma.stockHolding.findMany({ where: { userId }, orderBy: { symbol: "asc" } }),
  ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  if (!wallet) throw new ApiError(404, "Wallet not found.");
  let value = new Prisma.Decimal(0);
  let cost = new Prisma.Decimal(0);
  let complete = true;
  let stale = false;
  const holdings = await Promise.all(positions.map(async holding => {
    const totalQuantity = holding.quantity + holding.locked;
    const quote = await marketService.getQuote(holding.symbol);
    const price = quote.last ?? quote.bid;
    const currentValue = price ? new Prisma.Decimal(price).mul(totalQuantity) : null;
    const costBasis = holding.avgPrice.mul(totalQuantity);
    if (totalQuantity > 0 && currentValue === null) complete = false;
    if (totalQuantity > 0 && quote.status !== "fresh") stale = true;
    if (currentValue) value = value.add(currentValue);
    cost = cost.add(costBasis);
    return { ...holding, totalQuantity, avgPrice: holding.avgPrice.toString(),
      currentPrice: price, currentValue: currentValue?.toFixed(2) ?? null,
      costBasis: costBasis.toFixed(2), unrealizedPnL: currentValue?.sub(costBasis).toFixed(2) ?? null,
      quoteStatus: quote.status, asOf: quote.asOf };
  }));
  const totalCash = wallet.balance.add(wallet.lockedBalance);
  return { currency: "USD", wallet: { ...wallet, balance: wallet.balance.toFixed(2),
    lockedBalance: wallet.lockedBalance.toFixed(2), totalCash: totalCash.toFixed(2) }, holdings,
    summary: { holdingsValue: complete ? value.toFixed(2) : null, costBasis: cost.toFixed(2),
      totalEquity: complete ? totalCash.add(value).toFixed(2) : null,
      unrealizedPnL: complete ? value.sub(cost).toFixed(2) : null, complete, stale } };
}
