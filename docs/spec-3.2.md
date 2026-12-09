# Checkout spec 3.2

Sample document for Relay's demo runs. Northwind and its people are made up.

Owner: Priya (payments). Product: Maya.

## §1 Scope

Card payments in checkout: the 3D Secure check, and what the customer reads when a payment fails.

## §2 Payment flow

1. The customer submits the card.
2. Checkout asks the card's bank to authenticate the customer (3D Secure). See §6.
3. Checkout charges the card.
4. On any failure the customer reads a decline message (§4, §5) and can try again.

## §3 Amounts

Amounts are integers in the currency's minor unit, such as cents.

## §4 Fraud

Never reveal fraud signals to the customer.

## §5 Decline messages

Every decline shows a message from locales/en/checkout.json. A message says what the customer can do next. It never
includes the bank's raw decline code.

## §6 3D Secure

The bank has 10 seconds to answer a 3DS check (BANK_TIMEOUT_MS).
Retry a timed-out 3DS check at most twice, then show the decline message.
Don't retry a check the bank answered, even when it failed.

## §7 Coupons

Checkout reads coupons from the coupons table. coupons_legacy was replaced by coupons in release 41 and is kept, read
only, until it is removed.
