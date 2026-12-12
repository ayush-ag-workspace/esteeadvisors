/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Override the WebSocket URL (default: same host, path /ws, proxied to the server in dev). */
  readonly VITE_WS_URL?: string;
}
