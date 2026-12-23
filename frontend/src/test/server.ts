import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { API_BASE } from "@/lib/api/client";
import { config } from "./fixtures";

export const url = (path: string) => API_BASE + path;
export const apiError = (status: number, code: string, message: string, fields: Record<string, string> | null = null) =>
  HttpResponse.json({ error: { code, message, fields } }, { status });

export const server = setupServer(
  http.get(url("/config"), () => HttpResponse.json(config)),
  http.get(url("/health"), () => HttpResponse.json({ status: "ok", version: "test" })),
);
