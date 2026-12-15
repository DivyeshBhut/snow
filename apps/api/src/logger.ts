function serializeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "Unknown error";
}

export function logInfo(
  event: string,
  context?: Record<string, unknown>
): void {
  process.stdout.write(
    `${JSON.stringify({
      level: "info",
      event,
      ...context,
      timestamp: new Date().toISOString(),
    })}\n`
  );
}

export function logError(
  event: string,
  error: unknown,
  context?: Record<string, unknown>
): void {
  process.stderr.write(
    `${JSON.stringify({
      level: "error",
      event,
      error: serializeError(error),
      ...context,
      timestamp: new Date().toISOString(),
    })}\n`
  );
}
