import type { DatabaseSync } from "node:sqlite";

// A coupon from before release 41, read from coupons_legacy. Checkout reads the coupons table now (spec 3.2 §7).
export function findLegacyCoupon(db: DatabaseSync, code: string) {
  return db.prepare("select code, percent_off, expires_on from coupons_legacy where code = ?").get(code);
}
