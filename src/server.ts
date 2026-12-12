import { buildApp } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./db/prisma.js";
const app = await buildApp();
let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  const timeout = setTimeout(() => process.exit(1), 10000).unref();
  try { await app.close(); await prisma.$disconnect(); }
  finally { clearTimeout(timeout); }
}
process.once("SIGINT", () => { void shutdown(); });
process.once("SIGTERM", () => { void shutdown(); });
try {
  await prisma.$queryRaw`SELECT 1`;
  await app.listen({ port: env.PORT, host: env.HOST });
} catch (error) {
  app.log.error(error);
  await shutdown();
  process.exitCode = 1;
}
