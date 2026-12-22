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

- One orchestrated moment on the landing hero: a headline cast from hot to cool. No fade-up on every scroll section.
- In the app, motion only reports state: heat, cool, lock, reorder.
- Transform, opacity and colour only. Micro 150-200ms, transitions 250-350ms, cooling about 900ms. Exits are faster than entrances.
- `prefers-reduced-motion`: no travel or glow pulse; states change at once and remain distinguishable.

## Voice

Plain verbs. The action is "Write blog", then "Blog ready". Errors say what happened and what to do. Never invent testimonials, customer logos or usage numbers.
