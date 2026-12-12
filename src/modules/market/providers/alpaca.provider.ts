import axios from "axios";
import { env } from "../../../config/env.js";
import { ApiError } from "../../../utils/ApiError.js";
export type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };
export type Quote = { symbol: string; bid: string | null; ask: string | null; last: string | null;
  asOf: string | null; changePercent: number | null; status: "fresh" | "stale" | "unavailable"; source: string };
const positive = (value: unknown): string | null =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? String(value) : null;
const timestamp = (value: unknown): string | null =>
  typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null;
export class AlpacaProvider {
  private client = axios.create({ baseURL: env.ALPACA_BASE_URL, timeout: 8000,
    headers: { "APCA-API-KEY-ID": env.ALPACA_API_KEY, "APCA-API-SECRET-KEY": env.ALPACA_SECRET_KEY } });
  private configured() {
    if (!env.ALPACA_API_KEY || !env.ALPACA_SECRET_KEY) throw new ApiError(503, "Market data is not configured.");
  }
  async getQuote(symbol: string): Promise<Quote> {
    this.configured();
    const { data } = await this.client.get(`/v2/stocks/${encodeURIComponent(symbol)}/snapshot`, { params: { feed: env.ALPACA_FEED } });
    const quote = data.latestQuote;
    const last = positive(data.latestTrade?.p);
    const previous = positive(data.prevDailyBar?.c);
    return { symbol, bid: positive(quote?.bp), ask: positive(quote?.ap), last,
      asOf: timestamp(quote?.t), status: "stale", source: `Alpaca ${env.ALPACA_FEED.toUpperCase()}`,
      changePercent: last && previous ? (Number(last) / Number(previous) - 1) * 100 : null };
  }
  async getHistoricalCandles(symbol: string, range: "1D" | "1W" | "1M"): Promise<Candle[]> {
    this.configured();
    const days = { "1D": 1, "1W": 7, "1M": 31 }[range];
    const params = { timeframe: { "1D": "5Min", "1W": "1Hour", "1M": "1Day" }[range],
      start: new Date(Date.now() - days * 86400000).toISOString(), limit: 1000,
      feed: env.ALPACA_FEED, adjustment: "all", sort: "asc" };
    const { data } = await this.client.get(`/v2/stocks/${encodeURIComponent(symbol)}/bars`, { params });
    if (!Array.isArray(data.bars) && data.bars !== null) throw new ApiError(502, "Invalid candle response.");
    const candles: Candle[] = [];
    for (const bar of data.bars ?? []) {
      if (!timestamp(bar.t) || ![bar.o, bar.h, bar.l, bar.c].every(value => positive(value) !== null)
        || bar.l > Math.min(bar.o, bar.c) || bar.h < Math.max(bar.o, bar.c)
        || !Number.isFinite(bar.v) || bar.v < 0) throw new ApiError(502, "Invalid candle data.");
      candles.push({ time: Math.floor(Date.parse(bar.t) / 1000), open: bar.o, high: bar.h,
        low: bar.l, close: bar.c, volume: bar.v });
    }
    return [...new Map(candles.map(candle => [candle.time, candle])).values()].sort((a, b) => a.time - b.time);
  }
}
export const alpacaProvider = new AlpacaProvider();
