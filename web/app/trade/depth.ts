/**
 * Quote that buys the token up by `rise` (0.05 = 5%) at the pool's active liquidity, assuming it stays the same
 * over that range. `sqrtPriceX96` is the pool's, `tokenIs0` says which side the token is.
 */
export function depth(liquidity: bigint, sqrtPriceX96: bigint, tokenIs0: boolean, quoteDecimals: number, rise = 0.05) {
  const sqrt = Number(sqrtPriceX96) / 2 ** 96;
  const step = Math.sqrt(1 + rise) - 1;
  const raw = tokenIs0 ? Number(liquidity) * step * sqrt : (Number(liquidity) * step) / sqrt;
  return raw / 10 ** quoteDecimals;
}
