export const TOPIC_MIN = 3;
export const TOPIC_MAX = 500;

export function topicError(topic: string): string | undefined {
  const length = topic.trim().length;
  if (length === 0) return "Enter a topic first.";
  if (length < TOPIC_MIN) return `Use at least ${TOPIC_MIN} characters.`;
  if (length > TOPIC_MAX) return `Shorten the topic to ${TOPIC_MAX} characters. It has ${length}.`;
  return undefined;
}

export const STARTERS = [
  "How vector clocks order events across servers",
  "Postgres or SQLite for a small web app",
  "Set up a CI pipeline for a Python monorepo",
  "What changed in browser CSS this month",
];
