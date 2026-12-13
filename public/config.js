// Public site configuration. Game assets are served by the Worker from Cloudflare R2.
window.TEKKEN_CONFIG = {
  ROOM_SERVER_URL: "wss://tekken-room-worker.dhruvji6398.workers.dev",
  GAME_ASSET_URL: "https://tekken-room-worker.dhruvji6398.workers.dev/assets/tekken3.chd",
  BIOS_ASSET_URL: "https://tekken-room-worker.dhruvji6398.workers.dev/assets/SCPH1001.BIN",
  GAME_ASSET_NAME: "Tekken 3"
};