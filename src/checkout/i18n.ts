import { readFileSync } from "node:fs";

const messages: Record<string, string> = JSON.parse(readFileSync(new URL("../../locales/en/checkout.json", import.meta.url), "utf8"));

// The English message for a key. A missing key is a bug, so it throws rather than show the key to a customer.
export function t(key: string): string {
  const text = messages[key];
  if (text === undefined) throw new Error(`Missing message: ${key}`);
  return text;
}
