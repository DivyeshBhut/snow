import { z } from "zod";
import { requestJson, requestVoid } from "@/lib/http";

export const linkSchema = z.object({
  id: z.number(),
  title: z.string(),
  url: z.string(),
  category: z.string(),
  pinned: z.boolean().optional().default(false),
  createdAt: z.string(),
});

export type Link = z.infer<typeof linkSchema>;

const linkListSchema = z.array(linkSchema);
const categoryListSchema = z.array(z.string());

export interface LinkInput {
  title: string;
  url: string;
  category: string;
  pinned?: boolean;
}

export function listLinks(): Promise<Link[]> {
  return requestJson("/api/links", linkListSchema, undefined, "Failed to load links");
}

export function createLink(input: LinkInput): Promise<Link> {
  return requestJson(
    "/api/links",
    linkSchema,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    "Failed to save link"
  );
}

export function updateLink(id: number, input: LinkInput): Promise<Link> {
  return requestJson(
    `/api/links/${id}`,
    linkSchema,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    "Failed to update link"
  );
}

export function listLinkCategories(): Promise<string[]> {
  return requestJson(
    "/api/links/categories",
    categoryListSchema,
    undefined,
    "Failed to load folder order"
  );
}

export function reorderLinkCategories(categories: string[]): Promise<void> {
  return requestVoid(
    "/api/links/categories/reorder",
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ categories }),
    },
    "Failed to save folder order"
  );
}

export function renameLinkCategory(from: string, to: string): Promise<void> {
  return requestVoid(
    "/api/links/categories",
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ from, to }),
    },
    "Failed to rename category"
  );
}

export interface LinkOrderInput {
  id: number;
  category: string;
}

export function reorderLinks(links: LinkOrderInput[]): Promise<void> {
  return requestVoid(
    "/api/links/reorder",
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ links }),
    },
    "Failed to save link order"
  );
}

export function toggleLinkPin(id: number, pinned: boolean): Promise<Link> {
  return requestJson(
    `/api/links/${id}/pin`,
    linkSchema,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pinned }),
    },
    "Failed to update pin state"
  );
}

export function deleteLink(id: number): Promise<void> {
  return requestVoid(
    `/api/links/${id}`,
    { method: "DELETE" },
    "Failed to delete link"
  );
}
