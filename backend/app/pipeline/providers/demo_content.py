"""Scripted article text for demo mode.

The advice is general enough to be true of almost any topic. It never states facts about the topic
itself, because nothing has been researched.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass

from app.core.text import truncate
from app.schemas.blog import CreateBlog, Evidence

_LEAD = re.compile(
    r"^(?:please\s+)?(?:write\s+(?:a\s+|an\s+)?(?:blog\s+|post\s+|article\s+)*(?:about|on)\s+)?"
    r"(?:(?:an?|the)\s+)?(?:(?:beginner'?s?\s+|complete\s+|practical\s+)?(?:guide|introduction|intro)\s+to\s+)?"
    r"(?:how\s+to\s+|how\s+(?:do|does)\s+|how\s+|what\s+(?:is|are)\s+|why\s+|understanding\s+)?",
    re.I,
)
_TAIL = re.compile(r"\s+(?:works?|explained|matters?)$", re.I)


def subject_of(topic: str) -> str:
    """The noun phrase in a topic: "How vector databases work" becomes "vector databases"."""
    text = topic.strip().rstrip("?!.")
    short = _TAIL.sub("", _LEAD.sub("", text, count=1)).strip()
    return truncate(short if len(short) >= 3 else text, 60).rstrip("\u2026")


def capitalised(text: str) -> str:
    return text[:1].upper() + text[1:]


@dataclass(frozen=True, slots=True)
class Script:
    subject: str
    evidence: list[Evidence]
    data: CreateBlog

    def cite(self, index: int) -> str:
        if not self.evidence:
            return ""
        item = self.evidence[index % len(self.evidence)]
        return f" ([{item.title}]({item.url}))"


@dataclass(frozen=True, slots=True)
class DemoSection:
    title: str
    goal: str
    bullets: list[str]
    write: Callable[[Script], str]
    tags: tuple[str, ...] = ()
    code: bool = False
    cites: bool = False
    figure: str | None = None
    alt: str = ""
    caption: str = ""


def _opening(s: Script) -> str:
    language = ""
    if s.data.language.lower() not in ("english", "en"):
        language = f" You asked for {s.data.language}; the demo script is only available in English."
    sources = "Its sources are placeholders on example.com." if s.evidence else "It cites no sources."
    return f"""> **Sample article.** BlogForge wrote this in demo mode from a script, not with a language model. {sources}{language}

Most people meet {s.subject} halfway through. There is already a tool in place, a deadline attached to it, and a pile of advice that assumes you know the vocabulary. The quickest way in is to step back and ask one plain question: what would be harder, slower or riskier without it?

Write the answer down in a sentence. If you cannot, the rest of the work will drift, because every later choice gets judged against a goal nobody has agreed on.{s.cite(0)}

Three things are worth settling before you go further:

- **Who it is for.** Name one real person or team, not a segment.
- **What changes for them.** Describe the before and after in terms they would use.
- **What you will not do.** A short list of exclusions saves more time than a long list of features.

With those in hand, the rest of this article walks through {s.subject} in the order you are likely to need it: the parts, how they fit together, and how to try them on something small."""


def _parts(s: Script) -> str:
    return f"""It helps to see {s.subject} as three layers. Each one answers a different question, and mixing them up is a common source of confusion.

### Inputs

This is what you start with: data, requests, materials or constraints. Quality here sets a ceiling on everything above it. Spend time checking that inputs are complete and mean what you think they mean.

### Decisions

The middle layer turns inputs into choices. It might be a set of rules, a model, or a person with a checklist. What matters is that you can explain why it chose one option over another. If you cannot explain it, you cannot fix it when it goes wrong.{s.cite(1)}

### Outcomes

The top layer is what other people see. Judge the whole system here first, then work downwards to find the cause of a problem. Starting at the bottom feels thorough, but it often leads to polishing something nobody notices.

Keeping the layers separate also makes change cheaper. You can replace the decision step without touching the inputs, as long as the boundary between them is clear."""


def _loop(s: Script) -> str:
    return f"""The layers only become useful when they run as a loop. A single pass tells you very little; the second and third passes are where you learn.

1. **Collect** a small, representative set of examples. Twenty real ones beat a thousand invented ones.
2. **Decide** using the simplest method that could work, and record why each decision was made.
3. **Act** on the result somewhere low-risk, where a mistake is easy to undo.
4. **Review** what happened against the goal you wrote down, then change one thing.

Changing one thing at a time feels slow. It is still the fastest route, because you always know what caused the difference.{s.cite(2)}

> If two changes go in together and the result improves, you have learned that something worked. You have not learned what.

For {s.subject}, the review step is the one people skip. Put it in the calendar before you start. A fixed half hour each week is enough to notice drift while it is still cheap to correct."""


def _example(s: Script) -> str:
    return f"""Here is the loop as a short Python script. It scores a few options against weighted criteria and shows its reasoning, which makes it a handy way to compare choices about {s.subject}.

```python
from dataclasses import dataclass


@dataclass
class Option:
    name: str
    scores: dict[str, int]  # criterion -> score from 1 to 5


WEIGHTS = {{"value": 0.5, "effort": 0.3, "risk": 0.2}}


def total(option: Option) -> float:
    return sum(WEIGHTS[name] * score for name, score in option.scores.items())


options = [
    Option("Start small", {{"value": 3, "effort": 5, "risk": 5}}),
    Option("Build it all", {{"value": 5, "effort": 1, "risk": 2}}),
    Option("Buy a tool", {{"value": 4, "effort": 4, "risk": 3}}),
]

for option in sorted(options, key=total, reverse=True):
    print(f"{{option.name:<14}} {{total(option):.1f}}")
```

Running it prints:

```text
Start small    4.0
Buy a tool     3.8
Build it all   3.2
```

The numbers matter less than the argument they start. If the ranking surprises you, either a weight is wrong or your instinct is, and both are worth finding out. Change `WEIGHTS` and see how far you have to move it before the order flips. A ranking that flips easily is a sign to gather more evidence."""


def _compare(s: Script) -> str:
    return f"""There is rarely one right way to approach {s.subject}. Most options fall into three groups, and the best choice depends on how much you already know.

| Approach | Good when | Watch out for | First step |
| --- | --- | --- | --- |
| Start by hand | You are still learning what matters | It does not scale past a few cases | Do ten cases and take notes |
| Adopt a tool | The problem is common and well understood | You inherit its assumptions | Run a trial on real work |
| Build your own | Your needs are unusual and stable | Upkeep lasts longer than the build | Write down what you would not build |

Read the table from top to bottom. Starting by hand is not a lesser option; it is how you learn which tool to adopt, or whether building is worth it.{s.cite(3)}

Two questions settle most debates. How costly is it to reverse this choice in six months? And who will look after it once the interest wears off? If the answers are "very" and "nobody", pick something simpler."""


def _pitfalls(s: Script) -> str:
    return f"""Work on {s.subject} usually stalls for ordinary reasons. Knowing them in advance makes them easier to spot.

**Starting too big.** A large first version hides mistakes behind other mistakes. Cut the scope until you could throw the result away without regret.

**Measuring what is easy.** Counts and page views are simple to collect, and simple to improve without helping anybody. Tie at least one measure to the person you named at the start.

**Skipping the boring cases.** Empty inputs, duplicates and late arrivals make up a surprising share of real work. Put them in your first set of examples.{s.cite(4)}

**Losing the reasons.** Six months from now, someone will ask why it works this way. A two-line note next to each decision is enough to answer them.

None of these need special skill to avoid. They need somebody to ask about them out loud, early, while the answers are still cheap."""


def _measure(s: Script) -> str:
    return f"""You need a way to tell progress from activity. Choose measures before you begin, because it is hard to be honest about them afterwards.

A useful set is small and covers three angles:

- **One outcome** the person you are helping would recognise.
- **One cost**, such as hours spent or time to respond.
- **One guardrail** that should not get worse while the others improve.

Record a baseline first, even a rough one. Without it, any later number is just a number.{s.cite(5)}

Then set a review date and decide in advance what each result would lead you to do. If a poor result would not change your plans, the measure is decoration. For {s.subject}, two or three review cycles are normally enough to show a direction, though not enough to prove a cause. Say so when you share the results; people trust a report more when it is clear about its limits."""


def _reported(s: Script) -> str:
    if not s.evidence:
        return f"""No sources were available for this sample, so there is nothing to report about {s.subject} yet.

In a live run, this section would summarise what each source says and link to it. Where the sources are thin, BlogForge leaves the point out rather than guessing, and the article is shorter as a result.

Until then, treat this section as a placeholder for the shape of a roundup: one paragraph for each development, what happened first, and why it matters second."""
    items = "\n".join(
        f"- **{item.title}.** A placeholder report from {item.source}, standing in for a real story "
        f"about {s.subject}. [Read the source]({item.url})."
        for item in s.evidence[:4]
    )
    return f"""In a live run, this section would summarise real coverage of {s.subject}. The entries below show the layout with placeholder sources.

{items}

Each entry leads with what happened and links to where it was reported. Anything the sources do not support is left out, which is why a quiet week makes for a short roundup.

Read them side by side before drawing conclusions. When two reports describe the same event, the differences between them often tell you more than either one does alone."""


def _closing(s: Script) -> str:
    return f"""You do not need a large plan to begin with {s.subject}. You need one small thing finished by the end of the week.

- [ ] Write the goal in one sentence and show it to somebody.
- [ ] Collect twenty real examples, including a few awkward ones.
- [ ] Try the simplest approach on five of them.
- [ ] Note what surprised you, and change one thing.
- [ ] Book the review for the same time next week.

If the first pass goes badly, that is a good result: you found out in days, not months. Keep the notes, adjust the goal if it was wrong, and go around again.

The habit matters more than the method. Teams that review small pieces of work every week tend to end up somewhere sensible, even when they start in the wrong place."""


OPENING = DemoSection(
    "Where to start", "Decide what success looks like before choosing tools.",
    ["The question to ask first", "Who it is for and what changes", "What to leave out"],
    _opening, tags=("basics",), cites=True,
)  # fmt: skip
PARTS = DemoSection(
    "The three layers underneath", "Recognise the parts and what each one is responsible for.",
    ["Inputs set the ceiling", "Decisions must be explainable", "Outcomes are judged first"],
    _parts, tags=("concepts",), cites=True, figure="layers: Outcomes > Decisions > Inputs",
    alt="Three stacked layers labelled outcomes, decisions and inputs, with inputs at the base",
    caption="Judge from the top layer down, but build from the bottom up.",
)  # fmt: skip
LOOP = DemoSection(
    "How the pieces work together", "Run the parts as a loop and learn from each pass.",
    ["Collect a small set of examples", "Decide and act somewhere safe", "Review and change one thing"],
    _loop, tags=("process",), cites=True, figure="flow: Collect > Decide > Act > Review",
    alt="Flow diagram of four steps, collect, decide, act and review, with an arrow back to the start",
    caption="Each pass through the loop should change one thing.",
)  # fmt: skip
EXAMPLE = DemoSection(
    "A small working example", "Compare options with a short script you can run.",
    ["Score options against weights", "Read the output", "Test how fragile the ranking is"],
    _example, tags=("code",), code=True,
)  # fmt: skip
COMPARE = DemoSection(
    "Three ways to approach it", "Choose an approach that fits how much you know.",
    ["Start by hand", "Adopt a tool", "Build your own"],
    _compare, tags=("comparison",), cites=True,
)  # fmt: skip
PITFALLS = DemoSection(
    "Where it tends to go wrong", "Spot the common reasons work stalls.",
    ["Starting too big", "Measuring what is easy", "Skipping boring cases", "Losing the reasons"],
    _pitfalls, tags=("risks",), cites=True,
)  # fmt: skip
MEASURE = DemoSection(
    "How to tell it is working", "Pick measures that would change your mind.",
    ["Outcome, cost and guardrail", "Record a baseline", "Decide what each result means"],
    _measure, tags=("measurement",), cites=True,
)  # fmt: skip
REPORTED = DemoSection(
    "What the sources report", "See each development with its source.",
    ["One entry for each development", "Link every claim", "Leave out what is unsupported"],
    _reported, tags=("news",), cites=True,
)  # fmt: skip
CLOSING = DemoSection(
    "Your first week", "Leave with a short list of things to do.",
    ["Finish one small thing", "Review it", "Go around again"],
    _closing, tags=("next steps",),
)  # fmt: skip

OUTLINES = {
    "short": [OPENING, LOOP, EXAMPLE, CLOSING],
    "medium": [OPENING, PARTS, LOOP, EXAMPLE, COMPARE, CLOSING],
    "long": [OPENING, PARTS, LOOP, EXAMPLE, COMPARE, PITFALLS, MEASURE, CLOSING],
}
NEWS_OUTLINES = {
    "short": [OPENING, REPORTED, LOOP, CLOSING],
    "medium": [OPENING, REPORTED, PARTS, COMPARE, MEASURE, CLOSING],
    "long": [OPENING, REPORTED, PARTS, LOOP, COMPARE, PITFALLS, MEASURE, CLOSING],
}
BY_TITLE = {
    section.title: section for outline in (*OUTLINES.values(), *NEWS_OUTLINES.values()) for section in outline
}


def outline_for(length: str, news: bool) -> list[DemoSection]:
    return (NEWS_OUTLINES if news else OUTLINES)[length]
