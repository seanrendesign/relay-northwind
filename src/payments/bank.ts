import { BankTimeoutError } from "./errors.ts";

export const BANK_TIMEOUT_MS = 10_000; // spec 3.2 §6

export interface Session {
  id: string;
  amount: number; // minor units, spec 3.2 §3
  currency: string;
}

export interface ChallengeResult {
  status: "authenticated" | "failed";
}

export interface Bank {
  challenge(session: Session): Promise<ChallengeResult>;
}

// The card's bank, for 3D Secure. Sample code: the session decides the answer instead of a network call. A session
// whose id starts with "slow" never answers within BANK_TIMEOUT_MS, and one that starts with "fail" fails the check.
export const bank: Bank = {
  async challenge(session) {
    if (session.id.startsWith("slow")) throw new BankTimeoutError();
    return { status: session.id.startsWith("fail") ? "failed" : "authenticated" };
  },
};
