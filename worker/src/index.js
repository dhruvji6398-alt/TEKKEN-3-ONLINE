export class Room {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; this.peers = new Map(); }
  async fetch(request) {
    const url = new URL(request.url);
    if (request.headers.get("Upgrade") !== "websocket") return new Response("WebSocket required", {status:426});
    const role = url.searchParams.get("role");
    if (!["host","guest"].includes(role)) return new Response("Invalid role", {status:400});
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    const current = [...this.peers.values()].filter(p => p.readyState === WebSocket.OPEN);
    if (current.length >= 2 || current.some(p => p.role === role)) {
      server.send(JSON.stringify({type:"room-full"})); server.close(1008,"Room full"); return new Response(null,{status:101,webSocket:client});
    }
    this.peers.set(server, {role});
    server.send(JSON.stringify({type:"joined",role}));
    if (role === "guest") for (const [peer, info] of this.peers) if (peer !== server && info.role === "host" && peer.readyState === WebSocket.OPEN) peer.send(JSON.stringify({type:"peer-joined"}));
    server.addEventListener("message", event => {
      let msg; try { msg = JSON.parse(event.data); } catch { return; }
      if (!["signal","input"].includes(msg.type)) return;
      for (const [peer, info] of this.peers) {
        if (peer !== server && peer.readyState === WebSocket.OPEN) {
          if (msg.type === "input" && role !== "guest") continue;
          peer.send(JSON.stringify({type:msg.type,payload:msg.payload}));
        }
      }
    });
    const remove = () => {
      this.peers.delete(server);
      for (const [peer, info] of this.peers) if (peer.readyState === WebSocket.OPEN) peer.send(JSON.stringify({type:"peer-left"}));
    };
    server.addEventListener("close",remove); server.addEventListener("error",remove);
    return new Response(null,{status:101,webSocket:client});
  }
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const match = url.pathname.match(/^\/room\/([A-Z0-9]{6})$/i);
    if (!match) return new Response("Tekken room signalling worker", {headers:{"content-type":"text/plain"}});
    const id = env.ROOMS.idFromName(match[1].toUpperCase());
    return env.ROOMS.get(id).fetch(request);
  }
};
