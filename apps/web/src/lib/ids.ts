import { z } from "zod";

declare const linkIdBrand: unique symbol;
declare const serverIdBrand: unique symbol;
declare const serverRunIdBrand: unique symbol;
declare const todoIdBrand: unique symbol;
declare const todoTemplateIdBrand: unique symbol;

export type LinkId = number & { readonly [linkIdBrand]: true };
export type ServerId = number & { readonly [serverIdBrand]: true };
export type ServerRunId = number & { readonly [serverRunIdBrand]: true };
export type TodoId = number & { readonly [todoIdBrand]: true };
export type TodoTemplateId = number & { readonly [todoTemplateIdBrand]: true };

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

export function isTodoId(value: unknown): value is TodoId {
  return isPositiveInt(value);
}

export function isTodoTemplateId(value: unknown): value is TodoTemplateId {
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

export const todoIdSchema = z
  .number()
  .int()
  .positive()
  .refine(isTodoId, "Expected positive integer todo id");

export const todoTemplateIdSchema = z
  .number()
  .int()
  .positive()
  .refine(isTodoTemplateId, "Expected positive integer template id");
