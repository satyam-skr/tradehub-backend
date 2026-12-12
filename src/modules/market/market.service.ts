import { alpacaProvider, type Quote } from "./providers/alpaca.provider.js";
import { env } from "../../config/env.js";
import { prisma } from "../../db/prisma.js";
import { ApiError } from "../../utils/ApiError.js";
export type { Quote } from "./providers/alpaca.provider.js";
export class MarketService {
  private cache = new Map<string, { quote: Quote; fetchedAt: number }>();
  private pending = new Map<string, Promise<Quote>>();
  async requireSymbol(symbol: string) {
    const stock = await prisma.stock.findUnique({ where: { symbol } });
    if (!stock || ["BTC", "ETH"].includes(symbol)) throw new ApiError(404, "Unsupported US stock symbol.");
    return stock;
  }
  async instruments() {
    return prisma.stock.findMany({ where: { symbol: { notIn: ["BTC", "ETH"] } },
      select: { symbol: true, name: true }, orderBy: { symbol: "asc" } });
  }
  private withStatus(quote: Quote): Quote {
    const age = quote.asOf ? Date.now() - Date.parse(quote.asOf) : Infinity;
    const valid = quote.bid !== null && quote.ask !== null && Number(quote.bid) <= Number(quote.ask);
    return { ...quote, status: valid && age >= -5000 && age <= env.QUOTE_MAX_AGE_MS ? "fresh" :
      quote.asOf ? "stale" : "unavailable" };
  }
  async getQuote(symbol: string): Promise<Quote> {
    const cached = this.cache.get(symbol);
    if (cached && Date.now() - cached.fetchedAt < 5000) return this.withStatus(cached.quote);
    const pending = this.pending.get(symbol);
    if (pending) return pending;
    const request = (async () => {
      try {
        const quote = await alpacaProvider.getQuote(symbol);
        if (this.cache.size >= 500) this.cache.delete(this.cache.keys().next().value!);
        this.cache.set(symbol, { quote, fetchedAt: Date.now() });
        return this.withStatus(quote);
      } catch {
        // Display old values with an explicit stale status; never silently execute on them.
        const quote: Quote = cached?.quote ?? { symbol, bid: null, ask: null, last: null,
          asOf: null, changePercent: null, status: "unavailable", source: `Alpaca ${env.ALPACA_FEED.toUpperCase()}` };
        const unavailable = { ...quote, status: quote.asOf ? "stale" as const : "unavailable" as const };
        return unavailable;
      } finally { this.pending.delete(symbol); }
    })();
    this.pending.set(symbol, request);
    return request;
  }
  async getPrices(symbols: string[]) {
    const quotes = await Promise.all(symbols.map(symbol => this.getQuote(symbol)));
    return Object.fromEntries(quotes.map(quote => [quote.symbol, quote.last ? Number(quote.last) : null]));
  }
  async getPrice(symbol: string) {
    const quote = await this.getQuote(symbol);
    return quote.status === "fresh" && quote.ask ? Number(quote.ask) : null;
  }
  async getCandles(symbol: string, range: "1D" | "1W" | "1M" = "1D") {
    return alpacaProvider.getHistoricalCandles(symbol, range);
  }
}
export const marketService = new MarketService();
