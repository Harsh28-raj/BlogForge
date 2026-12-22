/* Runs the mock API and the Vite dev server together: npm run dev:mock */
import { createServer } from "vite";

process.env.PORT ??= "8010";
process.env.VITE_API_BASE_URL = `http://localhost:${process.env.PORT}`;
await import("./server.mjs");
const server = await createServer();
await server.listen();
server.printUrls();
