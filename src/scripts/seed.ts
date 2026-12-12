import { prisma } from '../db/prisma.js';

const stocks = [
  ['AAPL', 'Apple Inc.'], ['GOOGL', 'Alphabet Inc.'], ['TSLA', 'Tesla Inc.'],
  ['AMZN', 'Amazon.com Inc.'], ['MSFT', 'Microsoft Corp.'], ['NVDA', 'NVIDIA Corp.'],
  ['META', 'Meta Platforms Inc.'], ['NFLX', 'Netflix Inc.'],
] as const;

try {
  await prisma.$transaction(stocks.map(([symbol, name]) => prisma.stock.upsert({
    where: { symbol }, update: { name }, create: { symbol, name, exchange: 0 },
  })));
  console.info(`Seeded ${stocks.length} US stock instruments. Existing accounts were preserved.`);
} catch (error) {
  console.error('Instrument seeding failed:', error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
