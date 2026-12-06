export type ChannelType = "WEB" | "WHATSAPP" | "VOICE" | "MCP";

export interface InboundChannelMessage {
  channel: ChannelType;
  externalUserId: string;
  text: string;
  productId?: string;
  metadata?: Record<string, unknown>;
}

export interface OutboundChannelPayload {
  text: string;
  checkoutUrl?: string | null;
}

export interface ChannelAdapter {
  readonly channel: ChannelType;
  sendReply(
    recipientId: string,
    payload: OutboundChannelPayload,
    config: Record<string, string>,
  ): Promise<{ sent: boolean }>;
}
