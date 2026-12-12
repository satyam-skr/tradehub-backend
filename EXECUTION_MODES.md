# Paper execution modes

Set the backend `.env` flag and restart the API:

```dotenv
PAPER_EXECUTION_MODE=INTERNAL
```

Allowed values are `INTERNAL` and `QUOTE`. Omission defaults to `INTERNAL`; an invalid value stops startup. This is server configuration, not a user-controlled request field. Apply migrations with `npm run prisma:deploy` before starting the updated application.

## INTERNAL

Orders match other TradeHub users' resting orders, with price/time priority. The resting order supplies the execution price. Orders can remain open or partially filled if there is insufficient internal liquidity. The displayed order book contains only these orders. Existing market-order reference-price behavior is preserved.

## QUOTE

Buys simulate execution at the current ask; sells at the bid. A market order requires an eligible quote and fills completely within its creation transaction or is rejected. Buy limit orders fill when ask is at or below the limit; sell limits fill when bid is at or above the limit. Unmet limit orders remain open with reserved funds/shares. A background task checks persisted orders in batches every five seconds and starts again when the API restarts. Processing may take longer than five seconds for a large queue or slow provider.

Quotes must match the symbol, have valid positive non-crossed bid/ask prices, be marked fresh, and pass the configured `QUOTE_MAX_AGE_MS` age check. The check runs again during settlement, including transaction retries. Provider failures and stale quotes do not cause fills. Pending limit orders can be cancelled normally.

This simulation assumes full-size liquidity at the quoted price, with no fees or extra slippage. It does not implement exchange queue position, displayed quote-size limits, a separate exchange holiday/session calendar, or broker submission. Eligible fresh quotes may execute outside regular hours. These are explicit simulation limitations, not a promise of achievable real-market execution.

## Switching and persistence

The flag applies to newly created orders. Each order stores its mode. Existing orders never change mode or cross between engines. Existing quote orders continue being processed even after switching to INTERNAL; existing internal orders require internal counterparties or cancellation. Idempotent retries return the original order even if the flag has changed.

Quote fills store one order leg, quote source and timestamp; there is no fabricated counterparty account. Internal fills retain both buy and sell order legs. Both paths share cash/holding settlement and use serializable database transactions to protect against duplicate fills and cancellation races.

`GET /api/v1/market/execution` returns the active mode. The trading form shows that mode, and order history shows each order's stored mode. Configure all API instances consistently during rollout.
