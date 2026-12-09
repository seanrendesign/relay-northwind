import { bank as defaultBank, type Bank, type Session } from "./bank.ts";
import { isTimeout } from "./errors.ts";
import { withRetry } from "../lib/retry.ts";

// A 3DS check the bank didn't answer in time is tried again at most this many times (spec 3.2 §6).
const TIMEOUT_RETRIES = 2;

// Asks the card's bank to authenticate the customer before the card is charged (spec 3.2 §2, §6). When the last retry
// times out too, the timeout is passed on and checkout shows the decline message. A check the bank answered, even one
// that failed, is never retried.
export async function challenge(session: Session, bank: Bank = defaultBank) {
  return withRetry(() => bank.challenge(session), { retries: TIMEOUT_RETRIES, retryOn: isTimeout });
}
