export function generateProductQuickChips(product: {
  title?: string | null;
  tags?: string | null;
  descriptionText?: string | null;
}): string[] {
  const haystack = [
    product.title ?? "",
    product.tags ?? "",
    product.descriptionText ?? "",
  ]
    .join(" ")
    .toLowerCase();

  if (
    /\b(shirt|tee|hoodie|jacket|dress|jeans|pants|shoe|boot|sneaker|cotton|wool|linen|apparel|clothing)\b/.test(
      haystack,
    )
  ) {
    return ["Wash & care?", "Size & fit?", "Return policy?"];
  }

  if (
    /\b(usb|bluetooth|battery|watt|charger|laptop|phone|headphone|earbud|camera|gpu|rtx|electronic)\b/.test(
      haystack,
    )
  ) {
    return ["Battery life?", "Compatibility?", "Warranty?"];
  }

  if (
    /\b(spf|serum|cream|lotion|cleanser|skin|hair|vitamin|supplement|organic|vegan)\b/.test(
      haystack,
    )
  ) {
    return ["Key ingredients?", "Skin type?", "Shipping time?"];
  }

  if (
    /\b(table|chair|desk|sofa|lamp|mattress|shelf|wood|furniture|rug)\b/.test(
      haystack,
    )
  ) {
    return ["Dimensions?", "Assembly needed?", "Shipping time?"];
  }

  return ["Shipping time?", "Return policy?", "Size & fit?"];
}
