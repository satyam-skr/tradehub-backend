# Trading Platform Backend API Documentation

Base URL: `http://localhost:4000`
Swagger UI: `http://localhost:4000/documentation`
WebSocket: `ws://localhost:4000/ws/market`

## Authentication

Authentication uses JWT bearer token.

Header format:
`Authorization: Bearer <access_token>`

---

## Health Endpoints

### GET /
Checks API status.

Response `200`:
```json
{
  "status": "ok",
  "message": "api is up and running"
}
```

### GET /health
### GET /api/health
Checks API health.

Response `200`:
```json
{
  "status": "ok",
  "message": "api is healthy"
}
```

---

## Authentication Endpoints

### POST /api/v1/auth/signup
Create a user account.

Request body:
```json
{
  "email": "user@example.com",
  "password": "password123"
}
```

Response `201`:
```json
{
  "statusCode": 201,
  "data": {
    "user": {
      "id": "...",
      "email": "user@example.com",
      "createdAt": "2026-01-01T00:00:00.000Z",
      "updatedAt": "2026-01-01T00:00:00.000Z"
    },
    "accessToken": "..."
  },
  "message": "signup successful",
  "success": true
}
```

### POST /api/v1/auth/login
Login user.

Request body:
```json
{
  "email": "user@example.com",
  "password": "password123"
}
```

Response `200`:
```json
{
  "statusCode": 201,
  "data": {
    "user": {
      "id": "...",
      "email": "user@example.com"
    },
    "accessToken": "..."
  },
  "message": "login successful",
  "success": true
}
```

---

## Order Endpoints

### POST /api/v1/order/create
Creates a BUY/SELL order (LIMIT/MARKET).

Auth: required

Request body:
```json
{
  "symbol": "AAPL",
  "side": "BUY",
  "type": "LIMIT",
  "price": 185.5,
  "quantity": 10
}
```

Rules:
- `LIMIT` requires `price`
- `MARKET` must not provide `price`

Response `201`:
```json
{
  "statusCode": 201,
  "data": {
    "order": {
      "id": "...",
      "symbol": "AAPL",
      "side": "BUY",
      "type": "LIMIT",
      "price": 185.5,
      "quantity": 10,
      "filledQuantity": 0,
      "status": "OPEN",
      "userId": "...",
      "createdAt": "...",
      "updatedAt": "..."
    }
  },
  "message": "order created successfully",
  "success": true
}
```

### GET /api/v1/order/
Fetch authenticated user's OPEN/PARTIAL orders.

Auth: required

Response `200`:
```json
{
  "statusCode": 200,
  "data": {
    "orders": []
  },
  "message": "orders fetched successfully",
  "success": true
}
```

### DELETE /api/v1/order/:orderId
Cancel an order.

Auth: required

Response `200`:
```json
{
  "statusCode": 200,
  "data": {},
  "message": "orders deleted successfully",
  "success": true
}
```

### GET /api/v1/order/orderbook/:ticker
Fetch order book for a symbol.

Response `200`:
```json
{
  "statusCode": 200,
  "data": {
    "orderBook": {
      "symbol": "AAPL",
      "bids": [
        { "price": 184.8, "quantity": 20 }
      ],
      "asks": [
        { "price": 185.2, "quantity": 15 }
      ]
    }
  },
  "message": "orderBook fetched successfully",
  "success": true
}
```

---

## Portfolio Endpoint

### GET /api/v1/portfolio/
Fetch wallet and holdings.

Auth: required

Response `200`:
```json
{
  "statusCode": 200,
  "data": {
    "portfolio": {
      "wallet": {
        "id": "...",
        "userId": "...",
        "balance": 1000000,
        "lockedBalance": 0,
        "createdAt": "...",
        "updatedAt": "..."
      },
      "holdings": [
        {
          "id": "...",
          "userId": "...",
          "symbol": "AAPL",
          "quantity": 10,
          "locked": 0,
          "avgPrice": 180,
          "createdAt": "...",
          "updatedAt": "..."
        }
      ]
    }
  },
  "success": true
}
```

---

## Market Endpoints

Market prices are fetched from Alpaca with in-memory caching fallback.

### GET /api/v1/market/prices
Get tracked stock prices.

Response `200`:
```json
{
  "AAPL": 187.34,
  "MSFT": 415.22,
  "GOOG": null,
  "AMZN": 193.11
}
```

### GET /api/v1/market/price/:symbol
Get latest price for one symbol.

Response `200`:
```json
{
  "price": 187.34
}
```

Fallback response when provider fails and cache miss:
```json
{
  "price": null
}
```

### GET /api/v1/market/candles/:symbol
Get 1-minute candles (limit 100) from Alpaca bars endpoint.

Response `200`:
```json
{
  "candles": [
    {
      "t": "2026-04-12T10:30:00Z",
      "o": 186.9,
      "h": 187.5,
      "l": 186.8,
      "c": 187.3,
      "v": 14231,
      "n": 321,
      "vw": 187.12
    }
  ]
}
```

---

## Chatbot Endpoint

### POST /api/v1/stocky/chat
Send a message to trading assistant.

Auth: required

Request body:
```json
{
  "userMessage": "Should I average down AAPL?"
}
```

Response `200`:
```json
{
  "statusCode": 200,
  "data": {
    "chatbotResponse": "..."
  },
  "message": "message sent and response received",
  "success": true
}
```

---

## WebSocket Stream

### WS /ws/market
Broadcast payload every 5 seconds.

Message format:
```json
{
  "type": "PRICE_UPDATE",
  "prices": {
    "AAPL": 187.34,
    "MSFT": 415.22
  }
}
```

---

## Environment Variables

Required:
- `DATABASE_URL`
- `ACCESS_TOKEN_SECRET`
- `REFRESH_TOKEN_SECRET`
- `ACCESS_TOKEN_EXPIRY`
- `REFRESH_TOKEN_EXPIRY`
- `PORT`
- `GEMINI_API_KEY`
- `ALPACA_API_KEY`
- `ALPACA_SECRET_KEY`

Optional:
- `ALPACA_BASE_URL` (default: `https://data.alpaca.markets`)
