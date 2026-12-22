export type Theme = "system" | "light" | "dark";

const KEY = "pantry-theme";
const BAR: Record<"light" | "dark", string> = { light: "#f2f2f7", dark: "#000000" };

export function storedTheme(): Theme {
  const stored = localStorage.getItem(KEY);
  return stored === "dark" || stored === "light" ? stored : "system";
}

/**
 * Applies and remembers a theme. index.html sets the class itself before first
 * paint, so a stored choice never flashes the other theme; this also keeps the
 * browser's own bar in step, which otherwise follows only the system setting.
 */
export function applyTheme(theme: Theme): void {
  localStorage.setItem(KEY, theme);
  const root = document.documentElement;
  root.classList.remove("light", "dark");
  if (theme !== "system") root.classList.add(theme);
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => {
    const own = meta.media.includes("dark") ? "dark" : "light";
    meta.content = BAR[theme === "system" ? own : theme];
  });
}
