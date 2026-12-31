import type { ViewerServerMessage } from "@buildup/shared";
import { WebSocket } from "ws";

export interface BrowserMediaTransport {
  readonly mode: "websocket" | "webrtc";
  send(msg: ViewerServerMessage): void;
  close(code?: number, reason?: string): void;
}

export class WebSocketMediaTransport implements BrowserMediaTransport {
  readonly mode = "websocket" as const;

  constructor(private readonly ws: WebSocket) {}

  get isOpen(): boolean {
    return this.ws.readyState === WebSocket.OPEN;
  }

  get bufferedAmount(): number {
    return this.ws.bufferedAmount;
  }

  send(msg: ViewerServerMessage): void {
    if (this.ws.readyState !== WebSocket.OPEN) {
      return;
    }
    this.ws.send(JSON.stringify(msg));
  }

  close(code?: number, reason?: string): void {
    if (
      this.ws.readyState === WebSocket.OPEN ||
      this.ws.readyState === WebSocket.CONNECTING
    ) {
      this.ws.close(code, reason);
    }
  }
}
