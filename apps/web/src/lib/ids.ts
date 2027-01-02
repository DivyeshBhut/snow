import { z } from "zod";

declare const linkIdBrand: unique symbol;
declare const taskIdBrand: unique symbol;

export type LinkId = number & { readonly [linkIdBrand]: true };
export type TaskId = number & { readonly [taskIdBrand]: true };

function isPositiveInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

export function isLinkId(value: unknown): value is LinkId {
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

export const taskIdSchema = z
  .number()
  .int()
  .positive()
  .refine(isTaskId, "Expected positive integer task id");
