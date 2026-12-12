-- NOT VALID preserves pre-existing rows for explicit reconciliation while enforcing
-- the invariants on new and updated rows. Validate after checking legacy accounts.
ALTER TABLE "Wallet" ADD CONSTRAINT "Wallet_nonnegative" CHECK ("balance" >= 0 AND "lockedBalance" >= 0) NOT VALID;
ALTER TABLE "StockHolding" ADD CONSTRAINT "StockHolding_nonnegative" CHECK ("quantity" >= 0 AND "locked" >= 0 AND "avgPrice" >= 0) NOT VALID;
ALTER TABLE "Order" ADD CONSTRAINT "Order_valid_quantities" CHECK ("quantity" > 0 AND "filledQuantity" >= 0 AND "filledQuantity" <= "quantity") NOT VALID;
ALTER TABLE "Order" ADD CONSTRAINT "Order_valid_price" CHECK ("price" IS NULL OR "price" > 0) NOT VALID;
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_positive" CHECK ("quantity" > 0 AND "price" > 0) NOT VALID;
CREATE INDEX "Order_userId_createdAt_id_idx" ON "Order"("userId", "createdAt", "id");
CREATE INDEX "Order_symbol_status_side_price_createdAt_idx" ON "Order"("symbol", "status", "side", "price", "createdAt");
