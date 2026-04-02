import type { WSContext } from "hono/ws";

// Map userId → set of active WS connections
const connections = new Map<string, Set<WSContext>>();

export function addConnection(userId: string, ws: WSContext) {
  if (!connections.has(userId)) {
    connections.set(userId, new Set());
  }
  connections.get(userId)!.add(ws);
  console.log(
    `[ws] connected: user=${userId} total=${connections.get(userId)!.size}`,
  );
}

export function removeConnection(userId: string, ws: WSContext) {
  connections.get(userId)?.delete(ws);
  if (connections.get(userId)?.size === 0) {
    connections.delete(userId);
  }
}

export function broadcast(userId: string, data: unknown) {
  const conns = connections.get(userId);
  if (!conns || conns.size === 0) return;

  const payload = JSON.stringify(data);
  for (const ws of conns) {
    try {
      ws.send(payload);
    } catch {
      conns.delete(ws);
    }
  }
  console.log(`[ws] broadcast to user=${userId} conns=${conns.size}`);
}
