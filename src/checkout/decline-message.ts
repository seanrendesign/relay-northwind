import { t } from "./i18n.ts";

// The bank's reason for a decline, as the payments client reports it.
export type DeclineCode = "insufficient_funds" | "expired_card" | "suspected_fraud" | "bank_timeout" | "authentication_failed";

// What the customer reads when a payment is declined (spec 3.2 §5).
export function declineMessage(code: DeclineCode): string {
  switch (code) {
    case "insufficient_funds":
      return t("decline.funds");
    case "expired_card":
      return t("decline.expired");
    // Suspected fraud reads like any other declined card, so it reveals no fraud signal (spec 3.2 §4).
    case "authentication_failed":
    case "suspected_fraud":
      return t("decline.generic");
    default:
      return t("decline.unknown");
  }
}
