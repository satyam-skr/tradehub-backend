import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL to a separate test database.');
assert.match(new URL(process.env.TEST_DATABASE_URL).pathname, /_test$/, 'Test database name must end in _test.');
Object.assign(process.env, { NODE_ENV: 'test', DATABASE_URL: process.env.TEST_DATABASE_URL,
  GEMINI_API_KEY: '', ALPACA_API_KEY: '', ALPACA_SECRET_KEY: '',
  FRONTEND_ORIGINS: 'http://localhost:3000' });
const { buildApp } = await import('../dist/app.js');
const { prisma } = await import('../dist/db/prisma.js');
const { marketService } = await import('../dist/modules/market/market.service.js');
const { placeOrderSchema } = await import('../dist/validators/order.schema.js');
let app;
const users = [];
const symbols = [];
const headers = { 'x-tradehub-request': '1', origin: 'http://localhost:3000' };
before(async () => { app = await buildApp(); });
after(async () => {
  await app.close();
  await prisma.trade.deleteMany({ where: { OR: [
    { buyOrder: { userId: { in: users } } }, { sellOrder: { userId: { in: users } } },
  ] } });
  await prisma.order.deleteMany({ where: { userId: { in: users } } });
  await prisma.stock.deleteMany({ where: { symbol: { in: symbols } } });
  for (const userId of users) {
    await prisma.$transaction([
      prisma.auditLog.deleteMany({ where: { userId } }),
      prisma.idempotencyKey.deleteMany({ where: { userId } }),
      prisma.session.deleteMany({ where: { userId } }),
      prisma.stockHolding.deleteMany({ where: { userId } }),
      prisma.wallet.deleteMany({ where: { userId } }),
      prisma.user.delete({ where: { id: userId } }),
    ]);
  }
  await prisma.$disconnect();
});

test('session survives reload, rejects forged/cross-origin requests, and is revoked by logout', async () => {
  const email = `review-${randomUUID()}@example.test`;
  const signup = await app.inject({ method: 'POST', url: '/api/v1/auth/signup', headers,
    payload: { email: email.toUpperCase(), password: 'Test-password-42' } });
  assert.equal(signup.statusCode, 201, signup.body);
  const user = signup.json().data.user;
  users.push(user.id);
  assert.equal(user.email, email);
  assert.equal(user.password, undefined);
  assert.equal(signup.json().data.accessToken, undefined);
  const session = signup.cookies.find(cookie => cookie.name === 'tradehub_session');
  assert.ok(session.httpOnly);
  const cookie = `tradehub_session=${session.value}`;
  const me = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { cookie } });
  assert.equal(me.statusCode, 200);
  assert.equal(me.json().data.user.id, user.id);
  const stored = await prisma.session.findFirstOrThrow({ where: { userId: user.id } });
  assert.notEqual(stored.tokenHash, session.value);
  assert.equal((await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { cookie: 'tradehub_session=forged' } })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers: { ...headers, cookie, origin: 'https://untrusted.example' } })).statusCode, 403);
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers: { cookie } })).statusCode, 403);
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers: { ...headers, cookie } })).statusCode, 200);
  assert.equal((await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { cookie } })).statusCode, 401);
  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers,
    payload: { email, password: 'Test-password-42' } });
  assert.equal(login.statusCode, 200, login.body);
  const wrong = await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers,
    payload: { email, password: 'wrong-password' } });
  assert.equal(wrong.statusCode, 401);
  assert.equal(wrong.json().message, 'Invalid email or password.');
});

test('portfolio includes reserved cash/shares and isolates authenticated users', async () => {
  const signup = await app.inject({ method: 'POST', url: '/api/v1/auth/signup', headers,
    payload: { email: `review-${randomUUID()}@example.test`, password: 'Test-password-42' } });
  assert.equal(signup.statusCode, 201, signup.body);
  const userId = signup.json().data.user.id;
  users.push(userId);
  const cookie = `tradehub_session=${signup.cookies.find(item => item.name === 'tradehub_session').value}`;
  await prisma.wallet.update({ where: { userId }, data: { balance: 800, lockedBalance: 200 } });
  await prisma.stockHolding.deleteMany({ where: { userId } });
  await prisma.stockHolding.create({ data: { userId, symbol: 'AAPL', quantity: 3, locked: 2, avgPrice: 80 } });
  const original = marketService.getQuote;
  marketService.getQuote = async symbol => ({ symbol, last: '100', bid: '99', ask: '101', status: 'fresh', asOf: new Date().toISOString(), source: 'test', changePercent: 0 });
  try {
    const response = await app.inject({ method: 'GET', url: '/api/v1/portfolio/', headers: { cookie } });
    assert.equal(response.statusCode, 200, response.body);
    const portfolio = response.json().data.portfolio;
    assert.equal(portfolio.wallet.totalCash, '1000.00');
    assert.equal(portfolio.wallet.lockedBalance, '200.00');
    assert.equal(portfolio.holdings[0].totalQuantity, 5);
    assert.equal(portfolio.holdings[0].locked, 2);
    assert.equal(portfolio.summary.holdingsValue, '500.00');
    assert.equal(portfolio.summary.totalEquity, '1500.00');
    assert.equal(portfolio.summary.unrealizedPnL, '100.00');
    assert.equal((await app.inject({ method: 'GET', url: '/api/v1/portfolio/' })).statusCode, 401);
    marketService.getQuote = async symbol => ({ symbol, last: null, bid: null, ask: null, status: 'unavailable', asOf: null, source: 'test', changePercent: null });
    const unavailable = (await app.inject({ method: 'GET', url: '/api/v1/portfolio/', headers: { cookie } })).json().data.portfolio;
    assert.equal(unavailable.summary.totalEquity, null);
    assert.equal(unavailable.summary.complete, false);
    const ai = await app.inject({ method: 'POST', url: '/api/v1/stocky/chat', headers: { ...headers, cookie }, payload: { userMessage: 'Explain a limit order.' } });
    assert.equal(ai.statusCode, 503);
  } finally { marketService.getQuote = original; }
});

test('validation rejects fractional/nonpositive shares and invalid market/limit price combinations', () => {
  const order = { symbol: ' aapl ', side: 'BUY', type: 'LIMIT', price: 100, quantity: 1 };
  assert.equal(placeOrderSchema.parse(order).symbol, 'AAPL');
  for (const quantity of [0, -1, 1.5, Infinity, NaN, 1000001]) {
    assert.equal(placeOrderSchema.safeParse({ ...order, quantity }).success, false);
  }
  assert.equal(placeOrderSchema.safeParse({ ...order, type: 'MARKET' }).success, false);
  assert.equal(placeOrderSchema.safeParse({ ...order, price: undefined }).success, false);
});


test('real PostgreSQL settlement conserves cash and cost basis; concurrent cancellation refunds once', async () => {
  const { placeOrderService, deleteOrderByIdService, getMyOrdersService } = await import('../dist/modules/order/order.service.js');
  const [buyer, seller] = users;
  const symbol = `T${randomUUID().replaceAll('-', '').slice(0, 7).toUpperCase()}`;
  symbols.push(symbol);
  await prisma.stock.create({ data: { symbol, name: 'Integration fixture', exchange: 0 } });
  await prisma.wallet.update({ where: { userId: buyer }, data: { balance: 1000, lockedBalance: 0 } });
  await prisma.wallet.update({ where: { userId: seller }, data: { balance: 0, lockedBalance: 0 } });
  await prisma.stockHolding.create({ data: { userId: seller, symbol, quantity: 2, avgPrice: 90 } });
  await placeOrderService({ userId: seller, symbol, side: 'SELL', type: 'LIMIT', price: 90, quantity: 2 });
  const buy = await placeOrderService({ userId: buyer, symbol, side: 'BUY', type: 'LIMIT', price: 100, quantity: 2 });
  assert.equal(buy.status, 'FILLED');
  const buyerWallet = await prisma.wallet.findUniqueOrThrow({ where: { userId: buyer } });
  const sellerWallet = await prisma.wallet.findUniqueOrThrow({ where: { userId: seller } });
  assert.equal(buyerWallet.balance.toString(), '820');
  assert.equal(buyerWallet.lockedBalance.toString(), '0');
  assert.equal(sellerWallet.balance.toString(), '180');
  assert.equal((await prisma.stockHolding.findUniqueOrThrow({ where: { userId_symbol: { userId: buyer, symbol } } })).avgPrice.toString(), '90');
  assert.ok((await getMyOrdersService(buyer)).some(order => order.id === buy.id && order.status === 'FILLED'));
  const pending = await placeOrderService({ userId: buyer, symbol, side: 'BUY', type: 'LIMIT', price: 100, quantity: 2 });
  await Promise.all(Array.from({ length: 5 }, () => deleteOrderByIdService(pending.id, buyer)));
  const afterCancel = await prisma.wallet.findUniqueOrThrow({ where: { userId: buyer } });
  assert.equal(afterCancel.balance.toString(), '820');
  assert.equal(afterCancel.lockedBalance.toString(), '0');
  await assert.rejects(() => deleteOrderByIdService(pending.id, seller), error => error.statusCode === 404);

  const attempts = await Promise.allSettled(Array.from({ length: 2 }, () => placeOrderService({
    userId: buyer, symbol, side: 'BUY', type: 'LIMIT', price: 100, quantity: 8,
  })));
  assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(attempts.filter(result => result.status === 'rejected').length, 1);
  for (const result of attempts) if (result.status === 'fulfilled') await deleteOrderByIdService(result.value.id, buyer);
  const finalWallet = await prisma.wallet.findUniqueOrThrow({ where: { userId: buyer } });
  assert.equal(finalWallet.balance.toString(), '820');
  assert.equal(finalWallet.lockedBalance.toString(), '0');
});

test('duplicate requests create one order; market cancellation cannot mint cash; failed settlement rolls back', async () => {
  const { placeOrderService, deleteOrderByIdService } = await import('../dist/modules/order/order.service.js');
  const [buyer, seller] = users;
  const symbol = symbols[0];
  const key = randomUUID();
  const orderData = { userId: buyer, symbol, side: 'BUY', type: 'LIMIT', price: 50, quantity: 1 };
  const responses = await Promise.all(Array.from({ length: 4 }, () => placeOrderService(orderData, key)));
  assert.equal(new Set(responses.map(order => order.id)).size, 1);
  assert.equal(await prisma.auditLog.count({ where: { entityId: responses[0].id, action: 'ORDER_CREATED' } }), 1);
  await assert.rejects(() => placeOrderService({ ...orderData, quantity: 2 }, key), error => error.statusCode === 409);
  await deleteOrderByIdService(responses[0].id, buyer);
  const before = await prisma.wallet.findUniqueOrThrow({ where: { userId: buyer } });
  const original = marketService.getQuote;
  marketService.getQuote = async symbol => ({ symbol, last: '100', bid: '99', ask: '100', status: 'fresh', asOf: new Date().toISOString(), source: 'test', changePercent: 0 });
  try {
    const market = await placeOrderService({ userId: buyer, symbol, side: 'BUY', type: 'MARKET', quantity: 2 });
    await deleteOrderByIdService(market.id, buyer);
    const after = await prisma.wallet.findUniqueOrThrow({ where: { userId: buyer } });
    assert.equal(after.balance.toString(), before.balance.toString());
    assert.equal(after.lockedBalance.toString(), '0');
  } finally { marketService.getQuote = original; }

  await prisma.stockHolding.update({ where: { userId_symbol: { userId: seller, symbol } }, data: { quantity: 1 } });
  const sell = await placeOrderService({ userId: seller, symbol, side: 'SELL', type: 'LIMIT', price: 90, quantity: 1 });
  const sellerWallet = await prisma.wallet.findUniqueOrThrow({ where: { userId: seller } });
  await prisma.wallet.delete({ where: { userId: seller } });
  const ordersBefore = await prisma.order.count({ where: { userId: buyer } });
  try {
    await assert.rejects(() => placeOrderService({ ...orderData, price: 100 }, randomUUID()));
    assert.equal(await prisma.order.count({ where: { userId: buyer } }), ordersBefore);
    const after = await prisma.wallet.findUniqueOrThrow({ where: { userId: buyer } });
    assert.equal(after.balance.toString(), before.balance.toString());
    assert.equal(after.lockedBalance.toString(), '0');
    assert.equal((await prisma.order.findUniqueOrThrow({ where: { id: sell.id } })).filledQuantity, 0);
  } finally {
    await prisma.wallet.create({ data: { userId: seller, balance: sellerWallet.balance, lockedBalance: sellerWallet.lockedBalance } });
    await deleteOrderByIdService(sell.id, seller);
  }
});

test('database rejects negative balances and overfilled orders', async () => {
  const buyer = users[0];
  await assert.rejects(() => prisma.wallet.update({ where: { userId: buyer }, data: { balance: -1 } }));
  const order = await prisma.order.findFirstOrThrow({ where: { userId: buyer } });
  await assert.rejects(() => prisma.order.update({ where: { id: order.id }, data: { filledQuantity: order.quantity + 1 } }));
});

test('execution flag routes quote buys/sells, preserves mode on replay, and excludes quote orders from internal matching', async () => {
  const { env } = await import('../dist/config/env.js');
  const { placeOrderService, deleteOrderByIdService, getOrderBookService } = await import('../dist/modules/order/order.service.js');
  const { processPendingQuoteOrders } = await import('../dist/modules/matchEngine/quoteExecution.js');
  const [buyer, seller] = users;
  const symbol = `Q${randomUUID().replaceAll('-', '').slice(0, 7).toUpperCase()}`;
  symbols.push(symbol);
  await prisma.stock.create({ data: { symbol, name: 'Quote fixture', exchange: 0 } });
  await prisma.wallet.update({ where: { userId: buyer }, data: { balance: 1000, lockedBalance: 0 } });
  const original = marketService.getQuote;
  let ask = '100'; let bid = '99'; let asOf = () => new Date().toISOString();
  marketService.getQuote = async symbol => ({ symbol, last: ask, bid, ask, status: 'fresh', asOf: asOf(), source: 'test', changePercent: 0 });
  const process = () => processPendingQuoteOrders(error => { throw error; });
  try {
    env.PAPER_EXECUTION_MODE = 'QUOTE';
    const config = await app.inject({ method: 'GET', url: '/api/v1/market/execution' });
    assert.equal(config.json().data.executionMode, 'QUOTE');
    const key = randomUUID();
    const payload = { userId: buyer, symbol, side: 'BUY', type: 'MARKET', quantity: 2 };
    const buys = await Promise.all(Array.from({ length: 3 }, () => placeOrderService(payload, key)));
    const buy = buys[0];
    assert.equal(new Set(buys.map(order => order.id)).size, 1);
    assert.equal(buy.executionMode, 'QUOTE');
    assert.equal(buy.status, 'FILLED');
    const fills = await prisma.trade.findMany({ where: { buyOrderId: buy.id } });
    assert.equal(fills.length, 1);
    assert.equal(fills[0].sellOrderId, null);
    assert.equal(fills[0].price.toString(), '100');
    assert.equal(fills[0].quoteSource, 'test');
    assert.equal((await prisma.wallet.findUniqueOrThrow({ where: { userId: buyer } })).balance.toString(), '800');
    const sell = await placeOrderService({ ...payload, side: 'SELL', quantity: 1 });
    assert.equal(sell.status, 'FILLED');
    assert.equal((await prisma.trade.findFirstOrThrow({ where: { sellOrderId: sell.id } })).price.toString(), '99');
    assert.equal((await prisma.wallet.findUniqueOrThrow({ where: { userId: buyer } })).balance.toString(), '899');

    // Pending quotes stay out of the internal book and cannot be consumed after switching the flag.
    const pending = await placeOrderService({ ...payload, type: 'LIMIT', price: 90, quantity: 2 });
    assert.equal(pending.status, 'OPEN');
    assert.deepEqual((await getOrderBookService(symbol)).bids, []);
    env.PAPER_EXECUTION_MODE = 'INTERNAL';
    assert.equal((await placeOrderService(payload, key)).id, buy.id);
    await prisma.stockHolding.create({ data: { userId: seller, symbol, quantity: 1 } });
    const internal = await placeOrderService({ userId: seller, symbol, side: 'SELL', type: 'LIMIT', price: 80, quantity: 1 });
    assert.equal(internal.status, 'OPEN');
    assert.equal(internal.executionMode, 'INTERNAL');
    ask = '85'; bid = '84';
    // Simulates a restarted worker: all state is recovered from the database, even after the flag changes.
    await Promise.all([process(), process()]);
    const filled = await prisma.order.findUniqueOrThrow({ where: { id: pending.id } });
    assert.equal(filled.status, 'FILLED');
    assert.equal(await prisma.trade.count({ where: { buyOrderId: pending.id } }), 1);
    const wallet = await prisma.wallet.findUniqueOrThrow({ where: { userId: buyer } });
    assert.equal(wallet.balance.toString(), '729');
    assert.equal(wallet.lockedBalance.toString(), '0');
    const holding = await prisma.stockHolding.findUniqueOrThrow({ where: { userId_symbol: { userId: buyer, symbol } } });
    assert.equal(holding.quantity, 3);
    assert.equal(holding.avgPrice.toString(), '90');
    await deleteOrderByIdService(internal.id, seller);

    env.PAPER_EXECUTION_MODE = 'QUOTE';
    asOf = () => new Date(Date.now() - 120000).toISOString();
    await assert.rejects(() => placeOrderService(payload), error => error.statusCode === 503);
    const staleLimit = await placeOrderService({ ...payload, type: 'LIMIT', price: 100, quantity: 1 });
    assert.equal(staleLimit.status, 'OPEN');
    await process();
    assert.equal((await prisma.order.findUniqueOrThrow({ where: { id: staleLimit.id } })).status, 'OPEN');
    await deleteOrderByIdService(staleLimit.id, buyer);
    assert.equal((await prisma.wallet.findUniqueOrThrow({ where: { userId: buyer } })).lockedBalance.toString(), '0');
    asOf = () => new Date().toISOString();
    const sellLimit = await placeOrderService({ ...payload, side: 'SELL', type: 'LIMIT', price: 95, quantity: 1 });
    assert.equal(sellLimit.status, 'OPEN');
    bid = '96'; ask = '97';
    await Promise.all([process(), deleteOrderByIdService(sellLimit.id, buyer).catch(error => {
      assert.equal(error.statusCode, 409); // A committed fill legitimately wins cancellation.
    })]);
    const final = await prisma.order.findUniqueOrThrow({ where: { id: sellLimit.id } });
    assert.ok(['FILLED', 'CANCELLED'].includes(final.status));
    const finalHolding = await prisma.stockHolding.findUniqueOrThrow({ where: { userId_symbol: { userId: buyer, symbol } } });
    assert.equal(finalHolding.locked, 0);
    assert.equal(finalHolding.quantity, final.status === 'FILLED' ? 2 : 3);
    assert.equal(await prisma.trade.count({ where: { sellOrderId: sellLimit.id } }), final.status === 'FILLED' ? 1 : 0);
    // A newly listening API instance picks up a previously persisted quote order automatically.
    ask = '100'; bid = '99';
    const recovered = await placeOrderService({ ...payload, type: 'LIMIT', price: 80, quantity: 1 });
    assert.equal(recovered.status, 'OPEN');
    ask = '75'; bid = '74';
    env.PAPER_EXECUTION_MODE = 'INTERNAL';
    const restartedApp = await buildApp();
    try {
      await restartedApp.listen({ host: '127.0.0.1', port: 0 });
      let recoveredStatus;
      for (let attempt = 0; attempt < 40; attempt++) {
        recoveredStatus = (await prisma.order.findUniqueOrThrow({ where: { id: recovered.id } })).status;
        if (recoveredStatus === 'FILLED') break;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      assert.equal(recoveredStatus, 'FILLED');
    } finally { await restartedApp.close(); }
  } finally { marketService.getQuote = original; env.PAPER_EXECUTION_MODE = 'INTERNAL'; }
});


test('quote execution rejects stale, future, crossed, malformed and wrong-symbol quotes', async () => {
  const { executableQuotePrice } = await import('../dist/modules/matchEngine/quoteExecution.js');
  const valid = { symbol: 'AAPL', bid: '99.01', ask: '100.02', status: 'fresh', asOf: new Date().toISOString() };
  assert.equal(executableQuotePrice(valid, 'AAPL', 'BUY').toString(), '100.02');
  assert.equal(executableQuotePrice(valid, 'AAPL', 'SELL').toString(), '99.01');
  for (const patch of [{ status: 'stale' }, { bid: '0' }, { ask: 'NaN' }, { bid: 'Infinity' },
    { ask: '98' }, { symbol: 'MSFT' }, { asOf: 'invalid' }, { asOf: null },
    { asOf: new Date(Date.now() + 10000).toISOString() }, { asOf: new Date(Date.now() - 120000).toISOString() }]) {
    assert.equal(executableQuotePrice({ ...valid, ...patch }, 'AAPL', 'BUY'), null);
  }
});
