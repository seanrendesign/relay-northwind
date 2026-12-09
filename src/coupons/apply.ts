import type { DatabaseSync } from "node:sqlite";

type Coupon = { code: string; kind: "percent" | "amount"; value: number; expires_on: string | null };

// The order total after a coupon, in minor units. An unknown or expired coupon changes nothing.
export function applyCoupon(db: DatabaseSync, code: string, total: number, today: string): number {
  const coupon = db.prepare("select code, kind, value, expires_on from coupons where code = ?").get(code) as Coupon | undefined;
  if (!coupon || (coupon.expires_on !== null && coupon.expires_on < today)) return total;
  const off = coupon.kind === "percent" ? Math.round((total * coupon.value) / 100) : coupon.value;
  return Math.max(0, total - off);
}
