/* Scripted articles for the mock server. Sources use example.com, as the contract's demo mode does. */
const task = (id, title, goal, bullets, target_words, extra = {}) => ({
  id, title, goal, bullets, target_words, tags: [], requires_research: false, requires_citations: false, requires_code: false, ...extra,
});

export const clocks = {
  title: "How vector clocks order events across servers",
  kind: "explainer",
  tone: "technical",
  audience: "Backend developers who have used a database but not built one",
  mode: "hybrid",
  reason: "The idea is stable, but examples of current databases that use it need checking.",
  queries: ["vector clocks explained with example", "databases that use vector clocks", "vector clocks vs hybrid logical clocks"],
  keywords: ["vector clocks", "causality", "distributed systems", "concurrent writes"],
  description: "Vector clocks tell you which of two events came first without trusting any server's time. See how they work and when to use something simpler.",
  tasks: [
    task(1, "Why wall clocks mislead", "Show that timestamps cannot order events between servers", ["Clock drift", "A lost write"], 130, { requires_citations: true }),
    task(2, "Counting events instead of seconds", "Explain the data structure", ["One counter per server", "Merge rule"], 170, { requires_code: true, tags: ["python"] }),
    task(3, "Comparing two histories", "Teach the comparison rule", ["Before, after, concurrent"], 150),
    task(4, "What to do with a conflict", "Give practical options", ["Last write wins", "Merge", "Ask the user"], 140),
    task(5, "The cost of keeping track", "Be honest about growth", ["Size", "Pruning"], 110, { requires_research: true, requires_citations: true }),
    task(6, "When you need something else", "Help the reader choose", ["Single leader", "Hybrid logical clocks"], 140),
  ],
  bodies: [
    `Every server has a clock, and every clock is slightly wrong. Time services pull them back into line, but between corrections they drift by a few milliseconds, and two writes can easily land closer together than that.

Suppose a shopping cart is updated on server A at 10:00:00.120, and then on server B at 10:00:00.118. The second change happened later in the real world, yet its timestamp is earlier. A database that keeps the newest timestamp will throw it away, and it will do so **without an error** ([Example Engineering](https://example.com/clock-drift)).

The problem is not that the clocks are cheap. The problem is that we asked them a question they cannot answer.`,
    `A vector clock drops seconds altogether. Each server keeps a small table with one counter for every server it knows about, and follows two rules:

1. When something happens locally, add one to your own counter.
2. When a message arrives, take the larger value for every server, then add one to your own.

In Python the whole thing fits in a few lines:

\`\`\`python
def tick(clock, node):
    return {**clock, node: clock.get(node, 0) + 1}

def merge(mine, theirs, node):
    nodes = mine.keys() | theirs.keys()
    # Keep the most recent thing either side has seen.
    seen = {n: max(mine.get(n, 0), theirs.get(n, 0)) for n in nodes}
    return tick(seen, node)
\`\`\`

The counters are not times. They are a summary of *everything this server knew* at that moment.`,
    `With two clocks in hand, you compare them position by position. There are only three possible answers.

| Comparison | Meaning | Example |
|---|---|---|
| Every counter in X is at most the one in Y | X happened before Y | \`{A:1, B:0}\` and \`{A:2, B:1}\` |
| Every counter in Y is at most the one in X | Y happened before X | \`{A:3, B:1}\` and \`{A:2, B:1}\` |
| Each is ahead somewhere | They were concurrent | \`{A:2, B:0}\` and \`{A:1, B:1}\` |

The third row is the valuable one. Timestamps always produce a winner, even when there was no real order. A vector clock is able to say that neither side knew about the other.`,
    `Detecting a conflict is not the same as resolving it. The clock hands you two versions and leaves the decision to you.

- **Keep one.** Simple, and fine for data that is replaced as a whole, such as a cached profile picture.
- **Merge them.** Works when the data has a natural union. Two shopping carts can become one cart with both items.
- **Ask someone.** For a document or a price, showing both versions is often the only honest choice.

> Choose the rule before you choose the database. It is a product decision, and it is hard to change once data depends on it.`,
    `A vector clock grows with the number of writers. Three servers cost almost nothing. Ten thousand browsers, each acting as its own writer, cost far more than the values they protect.

Real systems keep the list short by letting servers, not clients, own the counters, and by dropping entries that have been quiet for a long time ([Example Storage Notes](https://example.com/pruning)). Dropping an entry can turn a clear order into a false conflict. That is safe, because it asks for an extra merge and never loses a write.`,
    `Most applications do not need any of this. If all writes go through one leader, its log already gives you a total order.

### Three questions to ask

1. Can two places accept a write for the same record at once?
2. Would silently losing one of those writes matter?
3. Can your application do something sensible with two versions?

If the answer to all three is yes, vector clocks are a good fit. If only the first two are, look at *hybrid logical clocks*, which stay close to real time and fit in a single number.`,
  ],
  evidence: [
    { title: "How far do server clocks drift?", url: "https://example.com/clock-drift", published_at: "2026-03-18", snippet: "We measured drift across a fleet for a month. Between corrections, the spread was regularly larger than the gap between two writes to the same row.", source: "Example Engineering" },
    { title: "Pruning version vectors safely", url: "https://example.com/pruning", published_at: "2026-01-09", snippet: "Removing an idle entry can only create a false conflict. It cannot hide a real one, which is why it is safe to do in the background.", source: "Example Storage Notes" },
    { title: "Vector clocks and hybrid logical clocks compared", url: "https://example.com/hlc-comparison", published_at: "2025-11-02", snippet: "Hybrid logical clocks trade the ability to detect concurrency for a fixed size.", source: "Example Systems Review" },
    { title: "Merging shopping carts", url: "https://example.com/cart-merge", published_at: null, snippet: null, source: "Example Commerce Blog" },
  ],
  images: [
    { alt: "Three servers exchanging messages, each with its own row of counters", caption: "Each server carries its own summary of what it has seen.", after: 1 },
    { alt: "Two histories splitting from one point and joining again", caption: "Two writes that never saw each other, and the merge that joins them.", after: 3 },
  ],
};

export const databases = {
  ...clocks,
  title: "Postgres or SQLite for a small web app",
  kind: "comparison",
  tone: "conversational",
  audience: "Developers starting a side project",
  mode: "closed_book",
  reason: "Both databases are mature and the trade-off has been stable for years.",
  queries: [],
  keywords: ["postgres", "sqlite", "side project"],
  description: "SQLite is enough for more web apps than most people think. Here is how to tell when you should start with Postgres instead.",
  evidence: [],
  tasks: [
    task(1, "Start with where the data lives", "Frame the real difference", ["A file or a server"], 120),
    task(2, "How many writers do you have?", "Explain write concurrency", ["One writer at a time"], 140, { requires_code: true }),
    task(3, "Backups you will really do", "Compare operations", ["Copying a file", "Managed backups"], 120),
    task(4, "Choosing today", "Give a clear answer", ["A short rule"], 110),
  ],
  bodies: [
    `SQLite is a library that reads and writes a file. Postgres is a server that you connect to. Almost every other difference follows from that one.

With SQLite there is no connection to open and no password to rotate, and a query costs about as much as a function call. The price is that your app and its data have to live on the same machine.`,
    `SQLite allows any number of readers but only one writer at a time. In write-ahead mode, readers do not wait for that writer:

\`\`\`sql
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;
\`\`\`

A single small write usually finishes in well under a millisecond, so a queue of writers is rarely a problem for a small app. A long import that holds the lock for a minute is.`,
    `A backup that needs effort is a backup that stops happening. For SQLite, one command gives you a safe copy while the app runs. For Postgres, a managed host will usually do it for you every night.

Whichever you pick, **restore one** before you need it.`,
    `Pick SQLite when one machine runs the app, and you like having nothing else to look after. Pick Postgres when you already know that two or more machines will write, or when you need its extensions.

Moving later is real work, but it is work you will only do for a project that succeeded.`,
  ],
  images: [{ alt: "A single file on one side and a server with many connections on the other", caption: "A file next to your app, or a service your app talks to.", after: 0 }],
};

export const pipeline = {
  ...databases,
  title: "Set up a CI pipeline for a Python monorepo",
  kind: "tutorial",
  tone: "professional",
  audience: "Teams with several Python packages in one repository",
  description: "Run only the tests that a change can affect, cache the slow parts, and keep one required check. A practical pipeline for a Python monorepo.",
  keywords: ["ci pipeline", "python monorepo", "github actions"],
  images: [],
  tasks: [
    task(1, "Find out what changed", "Limit work to affected packages", ["Path filters", "Shared code"], 120, { requires_code: true }),
    task(2, "Cache what is slow", "Cut the install time", ["Lock file as the key"], 110, { requires_code: true }),
    task(3, "Keep one required check", "Avoid blocked merges", ["A final gate job"], 110),
  ],
  bodies: [
    `A monorepo pipeline is slow for one reason: it tests everything on every change. Start by listing which packages a pull request touches, then add the packages that depend on them.

\`\`\`bash
git diff --name-only origin/main... | cut -d/ -f1-2 | sort -u
\`\`\`

Treat a change to shared code as a change to every package that imports it.`,
    `Installing dependencies usually takes longer than the tests. Use the lock file as the cache key, so the cache is reused until a dependency really changes.

\`\`\`yaml
key: deps-\${{ hashFiles('uv.lock') }}
\`\`\`

Do not cache test results at first. A stale result is harder to notice than a slow job.`,
    `If the required check is one of the package jobs, a pull request that skips that package can never merge. Add a last job that waits for all the others and passes when each one **succeeded or was skipped**.

Require only that job in your branch rules. You can then add packages without touching the settings again.`,
  ],
};

const PALETTES = [["#1F6B5C", "#C9D0D4", "#13191D"], ["#285A86", "#D3D9DD", "#13191D"], ["#4B585F", "#E8EBED", "#1F6B5C"]];
/** Flat printed plates, so image layout can be judged without shipping photographs. */
export function plate(seed) {
  const [a, b, c] = PALETTES[seed % PALETTES.length];
  const rows = [0, 1, 2]
    .map((r) => {
      const y = 230 + r * 190;
      const points = [0, 1, 2, 3].map((i) => 300 + i * 330 + ((seed * 37 + r * 71 + i * 53) % 120));
      const line = `<path d="M120 ${y}H1480" stroke="${c}" stroke-width="6"/>`;
      const dots = points.map((x, i) => `<circle cx="${x}" cy="${y}" r="${26 + ((i + r + seed) % 3) * 8}" fill="${(i + r) % 2 ? a : c}"/>`).join("");
      const link = r < 2 ? `<path d="M${points[r]} ${y}L${points[r + 1] - 40} ${y + 190}" stroke="${a}" stroke-width="10"/>` : "";
      return line + link + dots;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" width="1600" height="900"><rect width="1600" height="900" fill="${b}"/>${rows}</svg>`;
}

export function pickScript(topic) {
  if (/postgres|sqlite|database/i.test(topic)) return databases;
  if (/pipeline|ci\b/i.test(topic)) return pipeline;
  return clocks;
}
