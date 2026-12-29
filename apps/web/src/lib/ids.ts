import { z } from "zod";

declare const linkIdBrand: unique symbol;
declare const serverIdBrand: unique symbol;
declare const serverRunIdBrand: unique symbol;
declare const taskIdBrand: unique symbol;

export type LinkId = number & { readonly [linkIdBrand]: true };
export type ServerId = number & { readonly [serverIdBrand]: true };
export type ServerRunId = number & { readonly [serverRunIdBrand]: true };
export type TaskId = number & { readonly [taskIdBrand]: true };

function isPositiveInt(value: unknown): value is number {
  return (
    typeof value === "number" && Number.isInteger(value) && value > 0
  );
}

export function isLinkId(value: unknown): value is LinkId {
  return isPositiveInt(value);
}

export function isServerId(value: unknown): value is ServerId {
  return isPositiveInt(value);
}

export function isServerRunId(value: unknown): value is ServerRunId {
  return isPositiveInt(value);
}

export function isTaskId(value: unknown): value is TaskId {
  return isPositiveInt(value);
}

export const linkIdSchema = z
  .number()
  .int()
  .positive()
  .refine(isLinkId, "Expected positive integer link id");

export const serverIdSchema = z
  .number()
  .int()
  .positive()
  .refine(isServerId, "Expected positive integer server id");

export const serverRunIdSchema = z
  .number()
  .int()
  .positive()
  .refine(isServerRunId, "Expected positive integer server run id");

export const taskIdSchema = z
  .number()
  .int()
  .positive()
  .refine(isTaskId, "Expected positive integer task id");
