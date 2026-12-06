import { BigCommerceAdapter } from "./bigcommerce.adapter";
import type { CommerceAdapter, PlatformType } from "./commerce.types";
import { FeedAdapter } from "./feed.adapter";
import { ShopifyAdapter } from "./shopify.adapter";
import { WooCommerceAdapter } from "./woocommerce.adapter";

const adapters: Record<PlatformType, CommerceAdapter> = {
  SHOPIFY: new ShopifyAdapter(),
  WOOCOMMERCE: new WooCommerceAdapter(),
  BIGCOMMERCE: new BigCommerceAdapter(),
  CUSTOM_API: new FeedAdapter(),
};

export function getCommerceAdapter(platform: PlatformType): CommerceAdapter {
  return adapters[platform] ?? adapters.CUSTOM_API;
}
