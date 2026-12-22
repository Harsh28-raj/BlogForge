# Design brief

**Subject:** a tool that turns a topic into a researched, illustrated article, written by several agents at once.
**Audience:** developers and content marketers who will judge the output before publishing it.

## Idea: hot metal

Newspapers were once set in *hot metal*: a machine cast each line of type from molten lead, and the lines cooled into a page. BlogForge does the same with sections. So **heat means work in progress, and cool ink means finished.** Molten orange appears only on something live, or on the one primary action. A completed article has no orange in it.

**Signature:** the casting view. During a run each section is a metal slug in a page-shaped frame. It glows while its agent writes, streams its text, then cools to ink and locks into the page. Slugs heat and cool independently because agents run in parallel. Spend the boldness here and keep everything else quiet.

## Tokens (semantic CSS variables, light and dark)

| Role | Light | Dark |
|---|---|---|
| background (zinc) | `#E8EBED` | `#101417` |
| surface (sheet) | `#FAFBFB` | `#191F23` |
| foreground (ink) | `#13191D` | `#E9EDEF` |
| muted text (lead) | `#4B585F` | `#9FADB5` |
| border | `#C9D0D4` | `#2D363C` |
| molten (fill, ink text on top) | `#FF6A2B` | `#FF7A3D` |
| molten text | `#B23A06` | `#FF9A6B` |
| cooled / success | `#1F6B5C` | `#6CC3AF` |
| danger | `#B4232A` | `#FF8A8A` |

Verify 4.5:1 for all text. Status is never colour alone.

## Type

Libre Bodoni for the wordmark, page headlines and article titles. Public Sans for UI and article body. A monospace face in code blocks only. Self-host through `@fontsource`. Body 16px or larger, article measure about 68 characters. Sentence case everywhere.

## Layout

Left aligned and asymmetric. Rules and alignment do the grouping; use a card only for a real object, such as a blog in the library. Radius 2px on type-metal objects, 6px on controls. No gradient text, glassmorphism, decorative blobs, emoji icons, uppercase eyebrow labels, or identical three-card feature grids.

## Motion

The owner asked for a visibly animated product. Motion is generous, but every piece belongs to the foundry: metal pours, heats, casts, stamps, locks and cools. If a movement cannot be named with one of those verbs, leave it out.

**Landing**
- Hero: molten metal pours into the headline letter by letter, sparks leave the pour, and the letters cool to ink. The cast can be replayed. Pointer movement warms nearby letters, which then cool.
- Pipeline: one pinned, scroll-driven sequence. A topic travels through the real stages, splits into parallel slugs, and locks into a finished page. Scrolling back reverses it.
- Sample article: lines set themselves into the page as it enters.

**App**
- Submitting a topic: the topic text becomes the first slug of the casting view, as a shared element transition.
- Casting view: slugs drop into the frame with weight, shimmer with heat while writing, throw a few sparks when a section finishes, then cool and lock with a small settle. Sources arrive as type sorts sliding into a tray. The stage rail fills like a channel of metal.
- Completion: the frame unlocks and the slugs become the article in place. This is the biggest moment in the app and plays once per run.
- Library: covers and titles carry into the article page. Filtering reorders with layout animation. New items stamp in.
- Insights: bars are poured from the baseline and numbers roll to their value, once.
- Controls: buttons press down like a key and the primary one warms on hover. Dialogs, menus, tabs, toasts and theme changes all have a designed transition.

**Rules**
- Micro 120-200ms, transitions 250-450ms, cooling 900-1400ms, hero up to 2.5s. Springs for weight, ease-out for heat. Exits are faster than entrances.
- Never delay a task: input works during every animation, and nothing blocks reading or typing. The article itself stays still while it is being read.
- Animate transform, opacity, clip-path and colour. Particles use one small canvas, capped, paused when offscreen or when the tab is hidden. Target 60fps on a mid-range laptop.
- No generic fade-up on every section, no looping decoration on finished content, no scroll hijacking.
- `prefers-reduced-motion` or the in-app setting: no travel, particles, pinning or pulse. States change at once and remain distinguishable.

## Voice

Plain verbs. The action is "Write blog", then "Blog ready". Errors say what happened and what to do. Never invent testimonials, customer logos or usage numbers.
