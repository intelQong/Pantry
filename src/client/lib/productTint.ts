import { CATALOG } from "./catalog";

/** The seeded category colours, by the catalogue's own category tags. */
const TINT: Record<string, string> = {
  Produce: "#22c55e",
  Dairy: "#38bdf8",
  Meat: "#f43f5e",
  Grains: "#f59e0b",
  Spices: "#a855f7",
  Snacks: "#ec4899",
  Household: "#64748b",
  Personal: "#14b8a6",
};

const byName = CATALOG.map((c) => ({
  // "Atta (Wheat Flour)" should answer to "atta".
  name: c.name.toLowerCase().replace(/\s*\(.*\)/, ""),
  tint: TINT[c.category]!,
})).sort((a, b) => b.name.length - a.name.length);

/** A colour for a product by name alone, for lists that don't know its category. */
export function productTint(name: string): string {
  const n = name.toLowerCase();
  return (
    byName.find((c) => c.name === n) ??
    byName.find((c) => n.includes(c.name) || (n.length > 2 && c.name.includes(n)))
  )?.tint ?? "#8e8e93";
}
