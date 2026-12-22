import { productIcon } from "../lib/productIcon";
import { PRODUCT_ICON_PATHS } from "../lib/productIconPaths";
import { productTint } from "../lib/productTint";

const SIZES = { sm: "w-7 h-7", md: "w-9 h-9", lg: "w-11 h-11" } as const;

/**
 * A product's icon: a white glyph on a tile in its category's colour, the way
 * iOS Settings marks its rows. Something the keyword list doesn't know gets its
 * initial. Decorative: the name always sits beside it.
 */
export function ProductIcon({
  name,
  color,
  size = "md",
}: {
  name: string;
  /** The category's colour, where the caller knows it. */
  color?: string;
  size?: keyof typeof SIZES;
}) {
  const icon = productIcon(name);
  const paths = icon ? PRODUCT_ICON_PATHS[icon] : undefined;

  return (
    <span
      aria-hidden="true"
      className={`${SIZES[size]} shrink-0 inline-flex items-center justify-center rounded-[28%] text-white text-sm font-semibold select-none`}
      style={{ backgroundColor: color ?? productTint(name) }}
    >
      {paths ? (
        <svg viewBox="0 0 32 32" fill="currentColor" className="w-[68%] h-[68%]">
          {paths.map((p, i) => (
            <path key={i} d={p.d} fillRule={p.evenOdd ? "evenodd" : undefined} clipRule={p.evenOdd ? "evenodd" : undefined} />
          ))}
        </svg>
      ) : (
        name.trim().charAt(0).toUpperCase() || "?"
      )}
    </span>
  );
}
