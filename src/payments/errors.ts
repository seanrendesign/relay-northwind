import type { DeclineCode } from "../checkout/decline-message.ts";

// The bank didn't answer a 3D Secure check within BANK_TIMEOUT_MS.
export class BankTimeoutError extends Error {
  constructor() {
    super("The bank didn't answer in time");
    this.name = "BankTimeoutError";
  }
}

// The bank answered and declined the card.
export class BankDeclinedError extends Error {
  code: DeclineCode;
  constructor(code: DeclineCode) {
    super(`The bank declined the card: ${code}`);
    this.name = "BankDeclinedError";
    this.code = code;
  }
}

export const isTimeout = (error: unknown): boolean => error instanceof BankTimeoutError;
