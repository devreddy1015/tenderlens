import type { ContractorCard, ValueKind } from "./api";

/** The name of an amount, by what it is. PMGSY publishes the sanctioned cost of a road, not
 *  the price the contractor bid, so that is what the pages say. */
export const VALUE_LABEL: Record<ValueKind, string> = {
  award: "Contract value",
  sanctioned: "Sanctioned cost",
  estimate: "Estimated cost",
  mixed: "Value of works",
  "": "Value",
};

/** "2004–2019", or one year when the first and last are the same. */
export function activeYears(c: Pick<ContractorCard, "first_year" | "last_year">): string {
  if (!c.first_year || !c.last_year) return "—";
  return c.first_year === c.last_year ? String(c.first_year) : `${c.first_year}–${c.last_year}`;
}

export function place(district: string, state: string): string {
  return [district, state].filter(Boolean).join(", ");
}

export const ACTIVE_SINCE = [
  { v: "", label: "Any time" },
  { v: "2018", label: "Since 2018" },
  { v: "2015", label: "Since 2015" },
  { v: "2010", label: "Since 2010" },
];

export const MIN_WORKS = [
  { v: "", label: "Any number" },
  { v: "5", label: "5 or more" },
  { v: "20", label: "20 or more" },
  { v: "100", label: "100 or more" },
];
