import bcrypt from 'bcrypt';
import { serializable } from '../../db/transaction.js';
import { prisma } from '../../db/prisma.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLog } from '../../utils/Audit.js';
import type { CreateUserInput, LoginType } from '../../validators/auth.schema.js';
const grants = ['AAPL', 'GOOGL', 'TSLA', 'AMZN', 'MSFT', 'NVDA', 'META'].map(symbol => ({ symbol, quantity: 10 }));
export async function createUserService({ email, password }: CreateUserInput) {
  const hash = await bcrypt.hash(password, 10);
  return serializable(async tx => {
    if (await tx.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true } })) {
      throw new ApiError(409, 'An account with this email already exists.');
    }
    // Preserve the prototype's funding policy until the owner chooses a different starting balance.
    const user = await tx.user.create({ data: { email, password: hash,
      wallet: { create: { balance: 1000000, lockedBalance: 0 } }, stockHoldings: { createMany: { data: grants } } },
      select: { id: true, email: true, createdAt: true } });
    await auditLog(tx, user.id, 'ACCOUNT_OPENED', 'User', user.id,
      { currency: 'USD', virtualCash: '1000000', grantedShares: grants });
    return user;
  });
}
export async function loginUserService({ email, password }: LoginType) {
  const user = await prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } } });
  const valid = await bcrypt.compare(password, user?.password ?? '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy');
  if (!user || !valid) throw new ApiError(401, 'Invalid email or password.');
  return { id: user.id, email: user.email, createdAt: user.createdAt };
}
