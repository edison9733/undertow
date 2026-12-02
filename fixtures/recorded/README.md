# Recorded Coingecko responses

Recorded 2026-12-02T07:48:20.702Z with `npm run record`. 79 responses from the Coingecko API (on-chain endpoints for Solana).

Undertow replays these when no `COINGECKO_API_KEY` is set, and the app and CLI label every screen as recorded data with this date.
They are kept small and only so a judge can run the project without a key. On-chain data powered by Coingecko API: https://www.coingecko.com/en/api/

Full checks recorded:
- `TRUMP`: OFFICIAL TRUMP (TRUMP), mint `6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN`, verdict Caution, 1200 trades
- `2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM`: Claudia (CLAUDIA), mint `2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM`, verdict Caution, 1034 trades

Home-page scan recorded: CLAUDIA (`2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM`), BRK.Bx (`Xs6B6zawENwAbWVi7w92rjazLuAr5Az59qgWKcNb45x`), TRUMP (`6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN`), STONK (`6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx`), BUFFETTCOIN (`4bv1Vy4rsEeJJywDi4Ho59otbrG24Wj4N1KhAU3Npump`), ZEC (`A7bdiYdS5GjqGFtxf17ppRHtDKPkkRqbKtR27dxvQXaS`), BUFFETT (`GeGrjnLfeHs5snvTRrVZMcHjtKbceiZ5iLa2m8Uvpump`), Warren (`F48FcVZSX7yj17mN8ig4GQKY6gM4QK3gzRgxTrTegam4`).

## Payment-check examples recorded 2026-12-02T12:40:03.922Z

Recorded with `npm run record:pay`, which adds responses and never deletes or replaces any (5 new, 97 in all; 15 shared with an earlier recording were kept as recorded then). Run it again after `npm run record`, which clears this folder.
Jupiter exit quotes for these exact amounts are recorded too (files whose path starts with `jupiter:`). Solana RPC is not recorded: replays say the recipient's age and recent transactions were not checked.

- Pay 0.40 USDC to a wallet, limit 1 USD: USDC `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`, payer, $0.40 to `5g1m…dn8E`: pay
- Get paid 100 in a token that calls itself USDC: USDC `5vJmAfBjsS6wEHcgQGNm69P3fbyPmUU1dVfE5j1rraVZ`, payee, $100: block (PAY-1 block, PAY-6 block, PAY-9 warn)
- Get paid 25 TRUMP: is it worth taking?: TRUMP `6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN`, payee, $20: escrow (PAY-9 warn)

## Goods and trader examples recorded 2026-12-02T16:40:13.140Z

Recorded with `npm run record:goods`, which adds responses and never deletes or replaces any (17 new, 114 in all; 6 shared with an earlier recording were kept as recorded then). Run it again after `npm run record`, which clears this folder.
The goods examples are built from the recorded TRUMP fact check and replay with the data it was made from; their verdicts on that recording are below. The trader check is recorded live. Solana RPC is not recorded: replays say transactions and the wallet's age were not checked.

- A token fact check from vera, as delivered: holds
- The same delivery with two numbers changed: false (price false, real-share false)
- Trader check of `5g1m…dn8E`: holds $4.7M, 3 long-tail holdings checked
- Undertow's quick check of WBTC (`3NZ9…qmJh`), 2026-12-02T16:41Z: 7 more responses, added the same way. The balances kept from the earlier recording list WBTC among this wallet's long-tail holdings, so the replayed trader check needs it.
