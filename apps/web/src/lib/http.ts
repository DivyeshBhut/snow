import { z } from "zod";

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

export async function requestJson<T>(
  url: string,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  init?: RequestInit,
  fallbackError?: string
): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    throw new Error(await readApiErrorMessage(res, fallbackError));
  }
  const raw: unknown = await res.json();
  return schema.parse(raw);
}

export async function requestVoid(
  url: string,
  init?: RequestInit,
  fallbackError?: string
): Promise<void> {
  const res = await fetch(url, init);
  if (!res.ok) {
    throw new Error(await readApiErrorMessage(res, fallbackError));
  }
}
