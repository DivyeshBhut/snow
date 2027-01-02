export type LinkId = number & { readonly __brand: "LinkId" };
export type FixtureProfileId = number & { readonly __brand: "FixtureProfileId" };
export type FixtureFileId = number & { readonly __brand: "FixtureFileId" };
export type TodoId = number & { readonly __brand: "TodoId" };
export type TodoTemplateId = number & { readonly __brand: "TodoTemplateId" };
export type WorklogId = number & { readonly __brand: "WorklogId" };

export function isLinkId(value: number): value is LinkId {
  return Number.isInteger(value) && value > 0;
}

export function isFixtureProfileId(value: number): value is FixtureProfileId {
  return Number.isInteger(value) && value > 0;
}

export function isFixtureFileId(value: number): value is FixtureFileId {
  return Number.isInteger(value) && value > 0;
}

export function isTodoId(value: number): value is TodoId {
  return Number.isInteger(value) && value > 0;
}

export function isTodoTemplateId(value: number): value is TodoTemplateId {
  return Number.isInteger(value) && value > 0;
}

export function isWorklogId(value: number): value is WorklogId {
  return Number.isInteger(value) && value > 0;
}

export function parseLinkId(value: string | undefined): LinkId | null {
  const id = Number(value);
  return isLinkId(id) ? id : null;
}

export function parseFixtureProfileId(
  value: string | undefined
): FixtureProfileId | null {
  const id = Number(value);
  return isFixtureProfileId(id) ? id : null;
}

export function parseFixtureFileId(
  value: string | undefined
): FixtureFileId | null {
  const id = Number(value);
  return isFixtureFileId(id) ? id : null;
}

export function parseTodoId(value: string | undefined): TodoId | null {
  const id = Number(value);
  return isTodoId(id) ? id : null;
}

export function parseTodoTemplateId(
  value: string | undefined
): TodoTemplateId | null {
  const id = Number(value);
  return isTodoTemplateId(id) ? id : null;
}

export function parseWorklogId(value: string | undefined): WorklogId | null {
  const id = Number(value);
  return isWorklogId(id) ? id : null;
}
