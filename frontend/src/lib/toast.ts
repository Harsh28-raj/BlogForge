import { createStore } from "./store";

export interface Toast {
  id: number;
  tone: "info" | "success" | "error";
  message: string;
}

export const toastStore = createStore<Toast[]>([]);
let nextId = 1;

export function dismissToast(id: number) {
  toastStore.set(toastStore.get().filter((t) => t.id !== id));
}

export function toast(message: string, tone: Toast["tone"] = "info") {
  const id = nextId++;
  toastStore.set([...toastStore.get().slice(-2), { id, tone, message }]);
  setTimeout(() => dismissToast(id), tone === "error" ? 8000 : 4500);
}
