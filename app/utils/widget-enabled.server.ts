import prisma from "../db.server";

export async function isWidgetDisabledForShop(
  shop:
    | {
        id: string;
        widgetConfig?: { isEnabled?: boolean } | null;
      }
    | null
    | undefined,
): Promise<boolean> {
  if (!shop) return false;
  if (shop.widgetConfig && typeof shop.widgetConfig.isEnabled === "boolean") {
    return shop.widgetConfig.isEnabled === false;
  }
  if (typeof prisma.widgetConfig?.findUnique !== "function") {
    return false;
  }
  const cfg = await prisma.widgetConfig.findUnique({
    where: { shopId: shop.id },
    select: { isEnabled: true },
  });
  return cfg?.isEnabled === false;
}
