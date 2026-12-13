const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Range, If-Range, Content-Type",
  "Access-Control-Expose-Headers": "Accept-Ranges, Content-Length, Content-Range, ETag"
};

export class Room {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.peers = new Map();
  }

  async fetch(request) {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("WebSocket required", { status: 426 });
    }

    const role = new URL(request.url).searchParams.get("role");
    if (!["host", "guest"].includes(role)) {
      return new Response("Invalid role", { status: 400 });
    }

    for (const [socket] of this.peers) {
      if (socket.readyState !== WebSocket.OPEN) this.peers.delete(socket);
    }

    const active = [...this.peers.entries()];
    const full = active.length >= 2 || active.some(([, info]) => info.role === role);
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();

    if (full) {
      server.send(JSON.stringify({ type: "room-full" }));
      server.close(1008, "Room full");
      return new Response(null, { status: 101, webSocket: client });
    }

    this.peers.set(server, { role });
    server.send(JSON.stringify({ type: "joined", role }));

    const broadcast = (message) => {
      for (const [peer] of this.peers) {
        if (peer.readyState === WebSocket.OPEN) peer.send(JSON.stringify(message));
      }
    };

    if (this.peers.size === 2) broadcast({ type: "peer-joined" });

    server.addEventListener("message", (event) => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      if (!["signal", "input"].includes(msg.type)) return;
      if (msg.type === "input" && role !== "guest") return;
      for (const [peer] of this.peers) {
        if (peer !== server && peer.readyState === WebSocket.OPEN) {
          peer.send(JSON.stringify({ type: msg.type, payload: msg.payload }));
        }
      }
    });

    const remove = () => {
      if (!this.peers.has(server)) return;
      this.peers.delete(server);
      for (const [peer] of this.peers) {
        if (peer.readyState === WebSocket.OPEN) peer.send(JSON.stringify({ type: "peer-left" }));
      }
    };
    server.addEventListener("close", remove);
    server.addEventListener("error", remove);

    return new Response(null, { status: 101, webSocket: client });
  }
}

async function serveAsset(request, env, key) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (!["GET", "HEAD"].includes(request.method)) {
    return new Response("Method not allowed", { status: 405, headers: corsHeaders });
  }
  const object = await env.GAME_ASSETS.get(key, { range: request.headers });
  if (!object) return new Response("Arcade asset not found", { status: 404, headers: corsHeaders });

  const headers = new Headers(corsHeaders);
  object.writeHttpMetadata(headers);
  headers.set("Content-Type", "application/octet-stream");
  headers.set("Accept-Ranges", "bytes");
  headers.set("ETag", object.httpEtag);
  headers.set("Cache-Control", "public, max-age=86400");
  headers.set("Content-Length", String(object.range?.length ?? object.size));

  let status = 200;
  if (object.range) {
    const start = object.range.offset;
    const end = start + object.range.length - 1;
    headers.set("Content-Range", `bytes ${start}-${end}/${object.size}`);
    status = 206;
  }

  return new Response(request.method === "HEAD" ? null : object.body, { status, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    const assetRoutes = {
      "/assets/tekken3.chd": "tekken3.chd",
      "/assets/SCPH1001.BIN": "SCPH1001.BIN"
    };
    if (assetRoutes[url.pathname]) {
      return serveAsset(request, env, assetRoutes[url.pathname]);
    }

    const match = url.pathname.match(/^\/room\/([A-Z0-9]{6})$/i);
    if (!match) {
      return new Response("Tekken room signalling and arcade asset server", {
        headers: { "content-type": "text/plain" }
      });
    }

    const id = env.ROOMS.idFromName(match[1].toUpperCase());
    return env.ROOMS.get(id).fetch(request);
  }
};