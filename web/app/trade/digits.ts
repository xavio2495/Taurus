/** A decimal string cut (never rounded up) to `significant` digits, without trailing zeros. */
export function digits(value: string, significant = 6): string {
  const [whole, fraction = ""] = value.split(".");
  if (whole !== "0") {
    // a large whole part stays exact; only its decimals are cut
    const kept = fraction.slice(0, Math.max(0, significant - whole.length)).replace(/0+$/, "");
    return kept ? `${whole}.${kept}` : whole;
  }
  const zeros = fraction.length - fraction.replace(/^0+/, "").length;
  const kept = fraction.slice(0, zeros + significant).replace(/0+$/, "");
  return kept ? `0.${kept}` : "0";
}
