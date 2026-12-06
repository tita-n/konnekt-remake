import "server-only";
import { inboxChannel, type PointerEvent, type RealtimeGateway, type RealtimeToken } from "./types";

/**
 * Polling transport. Pointer events are no-ops because the client's sync loop
 * is the delivery mechanism; this keeps the same interface for feature code.
 */
export class PollingGateway implements RealtimeGateway {
  readonly mode = "polling" as const;

  channelFor(userId: string): string {
    return inboxChannel(userId);
  }

  async publishPointer(_userId: string, _event: PointerEvent): Promise<boolean> {
    return true;
  }

  async issueToken(_userId: string): Promise<RealtimeToken | null> {
    return null;
  }
}
