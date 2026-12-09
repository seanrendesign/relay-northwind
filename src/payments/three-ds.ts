import { bank as defaultBank, type Bank, type Session } from "./bank.ts";

// Asks the card's bank to authenticate the customer before the card is charged (spec 3.2 §2, §6).
export async function challenge(session: Session, bank: Bank = defaultBank) {
  return bank.challenge(session);
}
