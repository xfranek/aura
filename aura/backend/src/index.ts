import { Hono } from "hono";
import { logger } from "hono/logger";
import { cors } from "hono/cors";
import { serveStatic } from "hono/bun";
import { createBunWebSocket } from "hono/bun";
import { authRoutes } from "./routes/auth";
import { portfolioRoutes } from "./routes/portfolio";
import { transactionRoutes } from "./routes/transactions";
import { cardRoutes } from "./routes/card";
import { perkRoutes } from "./routes/perks";
import { webhookRoutes } from "./routes/webhooks";
import { demoRoutes } from "./routes/demo";
import { addConnection, removeConnection } from "./lib/ws";
import { verifyToken } from "./lib/auth";
import { startBalanceSyncLoop } from "./services/balanceSync";
import { startXperxSyncLoop } from "./services/xperxSync";
import { refreshFeeds } from "./lib/euler";

const app = new Hono();
const { upgradeWebSocket, websocket } = createBunWebSocket();

// Middleware
app.use("*", cors());
app.use("*", logger());

// Static files (checkout demo page)
app.use("/public/*", serveStatic({ root: "./" }));

// Health
app.get("/health", (c) => c.json({ status: "ok", timestamp: new Date().toISOString() }));

// Admin: poke feeds to reset staleness
app.post("/api/admin/refresh-feeds", async (c) => {
  await refreshFeeds();
  return c.json({ status: "ok" });
});

// Routes
app.route("/api/auth", authRoutes);
app.route("/api/portfolio", portfolioRoutes);
app.route("/api/transactions", transactionRoutes);
app.route("/api/card", cardRoutes);
app.route("/api/perks", perkRoutes);
app.route("/api/webhooks", webhookRoutes);
app.route("/api/demo", demoRoutes);

// WebSocket — client sends token as first message to authenticate
app.get(
  "/ws",
  upgradeWebSocket((c) => {
    let userId: string | null = null;

    return {
      async onMessage(event, ws) {
        // First message = auth token
        if (!userId) {
          const payload = await verifyToken(String(event.data));
          if (payload) {
            userId = payload.sub;
            addConnection(userId, ws);
            ws.send(JSON.stringify({ type: "connected", userId }));
          } else {
            ws.send(JSON.stringify({ type: "error", message: "Invalid token" }));
            ws.close();
          }
          return;
        }
        // Subsequent messages — ping/pong or ignored
        ws.send(JSON.stringify({ type: "pong" }));
      },
      onClose(_, ws) {
        if (userId) removeConnection(userId, ws);
      },
    };
  }),
);

// Refresh mock Chainlink feeds on startup so oracle doesn't revert with TooStale
refreshFeeds().catch((e) => console.error("[startup] feed refresh failed:", e));

// Start balance sync loop (every 5 minutes)
startBalanceSyncLoop(5 * 60 * 1000);
startXperxSyncLoop(15 * 1000);

console.log("Bridge backend running on :3000");
console.log("Endpoints:");
console.log("  POST /api/auth/register");
console.log("  POST /api/auth/login");
console.log("  GET  /api/portfolio");
console.log("  GET  /api/transactions");
console.log("  POST /api/card/create");
console.log("  GET  /api/card/details");
console.log("  POST /api/card/freeze");
console.log("  GET  /api/perks");
console.log("  POST /api/webhooks/bridge");
console.log("  POST /api/demo/setup");
console.log("  POST /api/demo/simulate");
console.log("  WS   /ws");

export default {
  port: Number(process.env.PORT ?? 3000),
  fetch: app.fetch,
  websocket,
};
