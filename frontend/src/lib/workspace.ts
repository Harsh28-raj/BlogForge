import { createStore } from "./store";

const KEY = "blogforge.workspace";
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const isWorkspaceId = (value: string) => UUID_V4.test(value.trim());

function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // randomUUID only exists in secure contexts; a plain-http LAN address is not one.
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

function load(): string {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && isWorkspaceId(saved)) return saved;
    const id = newId();
    localStorage.setItem(KEY, id);
    return id;
  } catch {
    return newId();
  }
}

export const workspaceStore = createStore(load());

export const getWorkspaceId = () => workspaceStore.get();

export function setWorkspaceId(value: string) {
  const id = value.trim().toLowerCase();
  if (!isWorkspaceId(id)) throw new Error("That is not a valid workspace id.");
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* Private mode: the id lasts for this tab only. */
  }
  workspaceStore.set(id);
}

export const resetWorkspace = () => setWorkspaceId(newId());
