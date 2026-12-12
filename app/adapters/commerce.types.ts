export type PlatformType =
  | "SHOPIFY"
  | "WOOCOMMERCE"
  | "BIGCOMMERCE"
  | "CUSTOM_API";

export interface NormalizedVariant {
  id: string;
  title: string;
  price: string;
  availableForSale: boolean;
}

export interface NormalizedProduct {
  externalProductId: string;
  title: string;
  descriptionText: string;
  variants: NormalizedVariant[];
  tags: string | null;
  metafieldsSummary: string | null;
}

export interface CatalogSyncResult {
  syncedCount: number;
  allPagesSucceeded: boolean;
  supportEmail: string | null;
}

export interface VariantAvailabilityResult {
  found: boolean;
  availableForSale: boolean;
  price: string | null;
  title: string | null;
}

export interface CartLineInput {
  externalVariantId: string;
  quantity: number;
}

export interface CartCheckoutResult {
  checkoutUrl: string;
  itemCount: number;
  ajaxAdd?: {
    endpoint: string;
    items: Array<{ id: number; quantity: number }>;
  };
}

export interface OrderStatusResult {
  found: boolean;
  orderNumber: string;
  fulfillmentStatus: string;
  trackingUrl?: string | null;
}

export interface AdapterContext {
  storeUrl: string;
  externalStoreId: string;
  credentials?: Record<string, unknown>;
}

/**
 * Platform-agnostic interface isolating catalog sync, webhook parsing,
 * variant availability checks, cart creation, and order status lookups.
 */
export interface CommerceAdapter {
  readonly platform: PlatformType;

  syncCatalog(ctx: AdapterContext): Promise<CatalogSyncResult>;

  parseProductWebhook(payload: Record<string, unknown>): NormalizedProduct | null;

  checkVariantAvailability(
    ctx: AdapterContext,
    externalProductId: string,
    externalVariantId: string,
  ): Promise<VariantAvailabilityResult>;

  createCartLink(
    ctx: AdapterContext,
    lines: CartLineInput[],
  ): Promise<CartCheckoutResult>;

  getOrderStatus?(
    ctx: AdapterContext,
    orderNumber: string,
    verificationToken?: string,
  ): Promise<OrderStatusResult>;
}
