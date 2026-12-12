import { setTimeout } from 'node:timers/promises';
import { Prisma } from '../generated/prisma/index.js';
import { prisma } from './prisma.js';
import { ApiError } from '../utils/ApiError.js';

// All account mutations use the same isolation/retry policy, including cancellation.
export async function serializable<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await prisma.$transaction(operation, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5000, timeout: 10000,
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2034') throw error;
      if (attempt === 4) throw new ApiError(409, 'The account changed during this request. Please retry.');
      await setTimeout(10 * 2 ** attempt);
    }
  }
  throw new ApiError(409, 'Please retry the request.');
}
