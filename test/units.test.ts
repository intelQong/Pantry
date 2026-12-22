import { describe, it, expect } from "vitest";
import { unitFor, formatQty } from "../src/client/lib/units";

describe("unitFor", () => {
  it.each([
    ["Milk", "litre"], ["Soybean Oil", "litre"], ["Eggs", "dozen"], ["Bananas", "dozen"],
    ["Basmati Rice", "kg"], ["Chicken", "kg"], ["Powdered Milk", "pack"], ["Condensed Milk", "can"],
    ["Coriander", "bunch"], ["Coriander Powder", "pack"], ["Bread", "loaf"], ["Shampoo", "bottle"],
    ["Eggplant", "kg"], ["Coconut", "pcs"], ["Chicken masala", "pack"], ["Cold Drinks", "litre"], ["Mugh Daal", "kg"], ["Youghurt", "kg"], ["Mystery thing", "pcs"],
  ])("%s is bought by the %s", (name, unit) => expect(unitFor(name)).toBe(unit));
});

it("formatQty pluralises only words", () => {
  expect(formatQty(2, "litre")).toBe("2 litres");
  expect(formatQty(1, "litre")).toBe("1 litre");
  expect(formatQty(2, "dozen")).toBe("2 dozen");
  expect(formatQty(1.5, "kg")).toBe("1.5 kg");
});
