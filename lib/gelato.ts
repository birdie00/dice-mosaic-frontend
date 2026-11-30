// lib/gelato.ts
// Server-only: places a print order with Gelato. Called directly by the Stripe webhook
// after a verified payment. There is deliberately NO public API route for this, so nobody
// on the internet can place orders on the Pipcasso Gelato account.

type Address = {
  line1?: string | null;
  line2?: string | null;
  city?: string | null;
  postal_code?: string | null;
  state?: string | null;
  country?: string | null;
};

export type GelatoOrderInput = {
  name?: string | null;
  email?: string | null;
  address?: Address | null;
  imageUrl?: string | null;
  productUid: string;
};

/** Places the order. Returns Gelato's order id, or throws an Error describing what failed. */
export async function submitGelatoOrder({ name, email, address, imageUrl, productUid }: GelatoOrderInput): Promise<string> {
  if (!name || !email || !address?.line1 || !imageUrl || !productUid) {
    const missing = Object.entries({ name, email, "address.line1": address?.line1, imageUrl, productUid })
      .filter(([, v]) => !v)
      .map(([k]) => k);
    throw new Error(`Missing required order info: ${missing.join(", ")}`);
  }

  const apiKey = process.env.GELATO_SECRET;
  if (!apiKey) throw new Error("GELATO_SECRET is not set");

  const orderPayload = {
    orderType: "order",
    orderReferenceId: `pipcasso-${Date.now()}`,
    customerReferenceId: email,
    currency: "USD",
    items: [
      {
        itemReferenceId: "dice-poster",
        productUid,
        quantity: 1,
        files: [{ type: "default", url: imageUrl }],
      },
    ],
    shippingAddress: {
      firstName: name.split(" ")[0],
      lastName: name.split(" ").slice(1).join(" ") || "-",
      addressLine1: address.line1,
      addressLine2: address.line2 || "",
      city: address.city,
      postCode: address.postal_code,
      state: address.state,
      country: address.country,
      email,
    },
    metadata: [{ key: "source", value: "dice-mosaic" }],
  };

  console.log("🌐 Sending Gelato v4 order:", { productUid, orderReferenceId: orderPayload.orderReferenceId });

  const gelatoRes = await fetch("https://order.gelatoapis.com/v4/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-KEY": apiKey },
    body: JSON.stringify(orderPayload),
  });

  const result = await gelatoRes.json().catch(() => ({}));
  if (!gelatoRes.ok) {
    console.error("❌ Gelato v4 API error:", result);
    throw new Error(`Gelato API error (HTTP ${gelatoRes.status}): ${JSON.stringify(result)}`);
  }

  console.log("✅ Gelato v4 order placed:", result?.id);
  return result.id;
}
