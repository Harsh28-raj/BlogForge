import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterAll, afterEach, beforeAll } from "vitest";
import { toastStore } from "@/lib/toast";
import { server } from "./server";

// Screens are loaded on demand, which can take more than the default second on a busy machine.
configure({ asyncUtilTimeout: 5000 });

/* jsdom has no modal dialogs, media queries or observers. These cover only what the app relies on. */
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.removeAttribute("open");
};
globalThis.IntersectionObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
} as unknown as typeof IntersectionObserver;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
// jsdom has no canvas, and logs an error when one is asked for.
HTMLCanvasElement.prototype.getContext = () => null;
Element.prototype.scrollIntoView ??= () => {};
window.scrollTo = () => {};

beforeAll(() => server.listen());
afterEach(() => {
  cleanup();
  server.resetHandlers();
  toastStore.set([]);
});
afterAll(() => server.close());
