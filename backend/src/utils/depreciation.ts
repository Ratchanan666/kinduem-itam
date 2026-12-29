/** Book value left at the end of the useful life (Thai accounting practice: keep 1 baht until disposal). */
export const SALVAGE_VALUE = 1;

const dayNumber = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export interface DepreciationInput {
  price: number;
  purchaseDate: string; // YYYY-MM-DD
  endOfLifeDate: string; // purchase date + useful life
  asOf: string;
}

/** Straight-line depreciation counted by day, from the purchase date to the end of the useful life. */
export function straightLine({ price, purchaseDate, endOfLifeDate, asOf }: DepreciationInput) {
  const start = dayNumber(purchaseDate);
  const totalDays = dayNumber(endOfLifeDate) - start;
  const depreciable = Math.max(0, price - SALVAGE_VALUE);
  const accumulatedAt = (iso: string) => {
    const days = Math.min(Math.max(dayNumber(iso) - start, 0), totalDays);
    return round2(totalDays > 0 ? (depreciable * days) / totalDays : 0);
  };
  const accumulated = accumulatedAt(asOf);
  return {
    accumulated,
    thisYear: round2(accumulated - accumulatedAt(`${Number(asOf.slice(0, 4)) - 1}-12-31`)),
    bookValue: round2(price - accumulated),
  };
}
