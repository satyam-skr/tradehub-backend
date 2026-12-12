import { Prisma } from "../generated/prisma/index.js";
export async function auditLog(tx: Prisma.TransactionClient, userId: string, action: string,
  entity: string, entityId: string, metadata: Prisma.InputJsonObject = {}) {
  await tx.auditLog.create({ data: { userId, action, entity, entityId, metadata } });
}
