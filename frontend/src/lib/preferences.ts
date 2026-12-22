import { createStore, useStore } from "./store";

export type ThemePreference = "system" | "light" | "dark";
export type MotionPreference = "system" | "full" | "reduced";

/* Keys and resolution rules are mirrored in public/theme-init.js, which runs before first paint. */
const THEME_KEY = "blogforge.theme";
const MOTION_KEY = "blogforge.motion";

function read<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = localStorage.getItem(key) as T | null;
    return value && allowed.includes(value) ? value : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* The choice still applies to this tab. */
  }
}
const media = (query: string) => (typeof matchMedia === "function" ? matchMedia(query) : null);
const prefersDark = media("(prefers-color-scheme: dark)");
const prefersReduced = media("(prefers-reduced-motion: reduce)");

const themeStore = createStore(read<ThemePreference>(THEME_KEY, ["system", "light", "dark"], "system"));
const motionStore = createStore(read<MotionPreference>(MOTION_KEY, ["system", "full", "reduced"], "system"));
export const reducedStore = createStore(false);

const isDark = (theme: ThemePreference) => theme === "dark" || (theme === "system" && !!prefersDark?.matches);
/** False when a choice would leave the page looking the same. */
export const looksDifferent = (theme: ThemePreference) => isDark(theme) !== isDark(themeStore.get());

function apply() {
  const root = document.documentElement;
  const dark = isDark(themeStore.get());
  root.dataset.theme = dark ? "dark" : "light";
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute("content", dark ? "#101417" : "#E8EBED");
  const motion = motionStore.get();
  const reduced = motion === "reduced" || (motion === "system" && !!prefersReduced?.matches);
  root.dataset.motion = reduced ? "reduced" : "full";
  reducedStore.set(reduced);
}

export function setTheme(value: ThemePreference) {
  write(THEME_KEY, value);
  themeStore.set(value);
  apply();
}
export function setMotion(value: MotionPreference) {
  write(MOTION_KEY, value);
  motionStore.set(value);
  apply();
}

prefersDark?.addEventListener?.("change", apply);
prefersReduced?.addEventListener?.("change", apply);
apply();

export const useTheme = () => useStore(themeStore);
export const useMotionPreference = () => useStore(motionStore);
/** The resolved value: the in-app choice first, then the operating system's. */
export const useReducedMotion = () => useStore(reducedStore);
