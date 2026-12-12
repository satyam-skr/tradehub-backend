CREATE TYPE "ExecutionMode" AS ENUM ('INTERNAL', 'QUOTE');
ALTER TABLE "Order" ADD COLUMN "executionMode" "ExecutionMode" NOT NULL DEFAULT 'INTERNAL';
ALTER TABLE "Trade" ADD COLUMN "executionMode" "ExecutionMode" NOT NULL DEFAULT 'INTERNAL',
  ADD COLUMN "quoteAsOf" TIMESTAMP(3), ADD COLUMN "quoteSource" TEXT,
  ALTER COLUMN "buyOrderId" DROP NOT NULL, ALTER COLUMN "sellOrderId" DROP NOT NULL;
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_execution_legs" CHECK (
  ("executionMode" = 'INTERNAL' AND "buyOrderId" IS NOT NULL AND "sellOrderId" IS NOT NULL)
  OR ("executionMode" = 'QUOTE' AND (("buyOrderId" IS NULL) <> ("sellOrderId" IS NULL))
      AND "quoteAsOf" IS NOT NULL AND "quoteSource" IS NOT NULL)
);
CREATE INDEX "Order_executionMode_status_createdAt_id_idx" ON "Order"("executionMode", "status", "createdAt", "id");
