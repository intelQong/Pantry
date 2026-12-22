/**
 * The unit something is normally bought in: milk by the litre, eggs by the
 * dozen, rice by the kilo. Shared with the Worker, which uses it when it creates
 * an item from a bare name. Always a default -- any unit can be typed instead.
 */

/** Offered while typing a unit. */
export const UNITS = ["pcs", "kg", "g", "litre", "ml", "dozen", "pack", "bottle", "jar", "can", "box", "bunch", "loaf", "roll", "bag"];

/** First match wins, so the exceptions ("milk powder") sit above the rule ("milk"). */
const RULES: Array<[RegExp, string]> = [
  [/\b(condensed milk|canned|tinned)\b/, "can"],
  [/\b(powdered milk|milk powder|ice cream|baking powder|milk ?shake|egg noodles|instant noodles|rice cakes?|dried plums?|nuggets|masala)\b/, "pack"],
  [/\b(coconut oil|hair oil|baby oil|shampoo|conditioner|lotion|hand ?wash|body ?wash|dish ?(soap|wash(ing)?)( liquid)?|(floor|toilet|glass) cleaner|bleach|vim|vinegar|sauces?|ketchup|essence)\b/, "bottle"],
  [/\b(peanut butter|honey|jam|jelly|pickles?|achar|mayonnaise|mayo|mustard paste|ghee)\b/, "jar"],
  [/\b(milk|oil|juice|(soft|cold) drinks?|cola|coke|water|buttermilk|labang|borhani)\b/, "litre"],
  [/\b(eggs?|bananas?)\b/, "dozen"],
  [/\b(coriander|cumin|jeera|turmeric|chilli|chili|garlic|ginger|onion) powder\b/, "pack"],
  [/\b(coriander|spinach|mint|spring onions?|shak|lettuce)\b/, "bunch"],
  [/\b(bread|loaf)\b/, "loaf"],
  [/\b(toilet paper|tissue rolls?|foil|cling film|kitchen towels?)\b/, "roll"],
  [/\b(coconut|pineapple|watermelon|jackfruit|cauliflower|cabbage|bottle gourd|lau|lemons?|limes?|buns?|toothpaste|soap|deodorant)\b/, "pcs"],
  [
    /\b(rice|atta|flour|maida|suji|semolina|daa?l|lentils?|chickpeas?|besan|kidney beans|poha|muri|sugar|salt|jaggery|gur|you?gh?urt|curd|paneer|chicken|beef|mutton|lamb|fish|hilsa|prawns?|shrimps?|rui|katla|pangash|tilapia|shutki|duck|liver|onions?|potato(es)?|tomato(es)?|garlic|ginger|green chill?i(es)?|carrots?|cucumbers?|aubergine|brinjal|eggplant|okra|pumpkin|gourd|radish|beans|peas|capsicum|mushrooms?|apples?|oranges?|mango(es)?|papaya|guava|grapes|pomegranate|litchi|dates|detergent)\b/,
    "kg",
  ],
  [/\b(spices?|cumin|jeera|nutmeg|cardamom|cinnamon|pepper|cloves|anise|seeds?|leaves|phoron|fenugreek|tamarind|yeast|cornflour|tea|coffee|biscuits?|cookies?|chips|nuts?|almonds|cashews|raisins?|peanuts?|chanachur|noodles|pasta|vermicelli|oats|cornflakes|cheese|butter|cream|chocolate|parath?as?|tissues?|pads?|batteries|bags?|razor|blades|turmeric)\b/, "pack"],
];

export function unitFor(name: string): string {
  const n = name.toLowerCase();
  return RULES.find(([pattern]) => pattern.test(n))?.[1] ?? "pcs";
}

const PLURAL: Record<string, string> = {
  litre: "litres", pack: "packs", bottle: "bottles", jar: "jars", can: "cans", box: "boxes",
  bunch: "bunches", loaf: "loaves", roll: "rolls", bag: "bags", cylinder: "cylinders",
  recharge: "recharges", month: "months",
};

/** "2 litres", "1 dozen", "1.5 kg". Units it doesn't know are left as typed. */
export function formatQty(qty: number, unit: string): string {
  return `${qty} ${qty > 1 ? (PLURAL[unit] ?? unit) : unit}`;
}
