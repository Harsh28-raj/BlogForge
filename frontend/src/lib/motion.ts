/**
 * Every timing in the product lives here: change a value and both the CSS and the JavaScript
 * animations follow. Durations are seconds. Verbs come from docs/DESIGN.md: pour, heat, cast,
 * stamp, lock, cool.
 */
export const DUR = {
  /** A key going down. */
  press: 0.12,
  /** Hover, colour and small state changes. */
  micro: 0.18,
  /** Leaving is quicker than arriving. */
  exit: 0.16,
  /** Dialogs, menus, panels. */
  enter: 0.32,
  /** Metal filling a cold slug. */
  pour: 0.42,
  /** Molten to ink. */
  cool: 1.1,
  /** Shared elements moving between screens. */
  carry: 0.44,
  /** The frame coming apart before the slugs become the article. */
  unlock: 0.36,
  /** Slugs travelling to their place in the article. */
  become: 0.7,
} as const;

export const EASE = {
  /** Fast in, long tail: how heat arrives and fades. */
  heat: [0.2, 0.7, 0.2, 1],
  exit: [0.4, 0, 1, 1],
  /** Liquid finding its level. */
  pour: [0.5, 0, 0.15, 1],
} as const;

/** Springs carry weight. Higher mass lands harder. */
export const SPRING = {
  /** A slug dropped into the frame. */
  drop: { type: "spring", stiffness: 380, damping: 24, mass: 1.15 },
  /** A finished slug pushed home against its neighbours. */
  lock: { type: "spring", stiffness: 520, damping: 22, mass: 0.9 },
  /** A sort sliding along a tray. */
  slide: { type: "spring", stiffness: 300, damping: 28, mass: 0.8 },
  /** Ink meeting paper: quick, almost no bounce. */
  stamp: { type: "spring", stiffness: 620, damping: 34, mass: 0.8 },
  /** Rows changing places, tab markers. */
  shift: { type: "spring", stiffness: 420, damping: 38 },
} as const;

export const STAGGER = { slug: 0.07, sort: 0.06, bar: 0.018 } as const;

export const HERO = {
  /** Before the first drop. */
  wait: 0.25,
  /** Between letters. 36 letters keep the whole pour, with cooling, under 2.5 s. */
  letter: 0.034,
  fill: 0.22,
  cool: 0.8,
} as const;

/** Mirrors the values that stylesheets need as custom properties. Called once at start. */
export function applyMotionTokens(root = document.documentElement) {
  const bezier = (points: readonly number[]) => `cubic-bezier(${points.join(", ")})`;
  for (const [name, value] of Object.entries(DUR)) root.style.setProperty(`--t-${name}`, `${value * 1000}ms`);
  for (const [name, value] of Object.entries(EASE)) root.style.setProperty(`--e-${name}`, bezier(value));
  root.style.setProperty("--hero-wait", `${HERO.wait * 1000}ms`);
  root.style.setProperty("--hero-letter", `${HERO.letter * 1000}ms`);
  root.style.setProperty("--hero-fill", `${HERO.fill * 1000}ms`);
  root.style.setProperty("--hero-cool", `${HERO.cool * 1000}ms`);
}

export const isReduced = () => document.documentElement.dataset.motion === "reduced";
