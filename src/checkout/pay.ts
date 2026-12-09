import { challenge } from "../payments/three-ds.ts";
import { BankDeclinedError } from "../payments/errors.ts";
import type { Bank, Session } from "../payments/bank.ts";
import { declineMessage } from "./decline-message.ts";

export type PayResult = { ok: true } | { ok: false; message: string };

// Runs the 3D Secure check for a card payment and turns any failure into the message the customer reads (spec 3.2 §2).
export async function pay(session: Session, bank?: Bank): Promise<PayResult> {
  try {
    const result = await challenge(session, bank);
    if (result.status !== "authenticated") return { ok: false, message: declineMessage("authentication_failed") };
    return { ok: true };
  } catch (error) {
    if (error instanceof BankDeclinedError) return { ok: false, message: declineMessage(error.code) };
    return { ok: false, message: declineMessage("bank_timeout") };
  }
}
