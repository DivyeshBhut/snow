import { z } from "zod";

export function apiUrl(url: string): string {
  if (!url.startsWith("/")) return url;
  const base =
    typeof window !== "undefined" ? window.desktopApi?.apiBaseUrl : undefined;
  return base ? `${base}${url}` : url;
}

export function withApiAuth(init?: RequestInit): RequestInit {
  const token =
    typeof window !== "undefined" ? window.desktopApi?.apiAuthToken : undefined;
  if (!token) return init ?? {};
  const headers = new Headers(init?.headers);
  if (!headers.has("X-Snow-Token")) {
    headers.set("X-Snow-Token", token);
  }
  return { ...init, headers };
}

export function apiFetch(url: string, init?: RequestInit): Promise<Response> {
  return fetch(apiUrl(url), withApiAuth(init));
}

const apiErrorBodySchema = z.object({
  error: z.string().optional(),
});

export async function readApiErrorMessage(
  res: Response,
  fallback?: string
): Promise<string> {
  try {
    const raw: unknown = await res.json();
    const parsed = apiErrorBodySchema.safeParse(raw);
    if (parsed.success && parsed.data.error) {
      return parsed.data.error;
    }
  } catch {
    // Non-JSON error body
  }
  return fallback || `Request failed with status ${res.status}`;
}

export interface RequestJsonOptions<T> {
  url: string;
  schema: z.ZodType<T, z.ZodTypeDef, unknown>;
  init?: RequestInit;
  fallbackError?: string;
}

export async function requestJson<T>({
  url,
  schema,
  init,
  fallbackError,
}: RequestJsonOptions<T>): Promise<T> {
  const res = await apiFetch(url, init);
  if (!res.ok) {
    throw new Error(await readApiErrorMessage(res, fallbackError));
  }
  const raw: unknown = await res.json();
  return schema.parse(raw);
}

export interface RequestVoidOptions {
  url: string;
  init?: RequestInit;
  fallbackError?: string;
}

export async function requestVoid({
  url,
  init,
  fallbackError,
}: RequestVoidOptions): Promise<void> {
  const res = await apiFetch(url, init);
  if (!res.ok) {
    throw new Error(await readApiErrorMessage(res, fallbackError));
  }
}
