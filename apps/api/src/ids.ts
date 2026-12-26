export type LinkId = number & { readonly __brand: "LinkId" };
export type ServerId = number & { readonly __brand: "ServerId" };
export type ServerRunId = number & { readonly __brand: "ServerRunId" };
export type FixtureProfileId = number & { readonly __brand: "FixtureProfileId" };
export type FixtureFileId = number & { readonly __brand: "FixtureFileId" };

export function isLinkId(value: number): value is LinkId {
  return Number.isInteger(value) && value > 0;
}

export function isServerId(value: number): value is ServerId {
  return Number.isInteger(value) && value > 0;
}

export function isServerRunId(value: number): value is ServerRunId {
  return Number.isInteger(value) && value > 0;
}

export function isFixtureProfileId(value: number): value is FixtureProfileId {
  return Number.isInteger(value) && value > 0;
}

export function isFixtureFileId(value: number): value is FixtureFileId {
  return Number.isInteger(value) && value > 0;
}

export function parseLinkId(value: string | undefined): LinkId | null {
  const id = Number(value);
  return isLinkId(id) ? id : null;
}

export function parseServerId(value: string | undefined): ServerId | null {
  const id = Number(value);
  return isServerId(id) ? id : null;
}

export function parseServerRunId(value: string | undefined): ServerRunId | null {
  const id = Number(value);
  return isServerRunId(id) ? id : null;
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
