import { z } from "zod";
import { requestJson, requestVoid } from "@/lib/http";
import { linkIdSchema, type LinkId } from "@/lib/ids";

export const linkSchema = z.object({
  id: linkIdSchema,
  title: z.string(),
  url: z.string(),
  category: z.string(),
  pinned: z.boolean().optional().default(false),
  createdAt: z.string(),
});

export type Link = z.infer<typeof linkSchema>;

const linkListSchema = z.array(linkSchema);
const categoryListSchema = z.array(z.string());

export const linkInputSchema = z.object({
  title: z.string(),
  url: z.string(),
  category: z.string(),
  pinned: z.boolean().optional(),
});

export type LinkInput = z.infer<typeof linkInputSchema>;

export function listLinks(): Promise<Link[]> {
  return requestJson({
    url: "/api/links",
    schema: linkListSchema,
    fallbackError: "Failed to load links",
  });
}

export function createLink(input: LinkInput): Promise<Link> {
  return requestJson({
    url: "/api/links",
    schema: linkSchema,
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    fallbackError: "Failed to save link",
  });
}

export function updateLink(id: LinkId, input: LinkInput): Promise<Link> {
  return requestJson({
    url: `/api/links/${id}`,
    schema: linkSchema,
    init: {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    fallbackError: "Failed to update link",
  });
}

export function listLinkCategories(): Promise<string[]> {
  return requestJson({
    url: "/api/links/categories",
    schema: categoryListSchema,
    fallbackError: "Failed to load folder order",
  });
}

export function reorderLinkCategories(categories: string[]): Promise<void> {
  return requestVoid({
    url: "/api/links/categories/reorder",
    init: {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ categories }),
    },
    fallbackError: "Failed to save folder order",
  });
}

export function renameLinkCategory(from: string, to: string): Promise<void> {
  return requestVoid({
    url: "/api/links/categories",
    init: {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ from, to }),
    },
    fallbackError: "Failed to rename category",
  });
}

export interface LinkOrderInput {
  id: LinkId;
  category: string;
}

export function reorderLinks(links: LinkOrderInput[]): Promise<void> {
  return requestVoid({
    url: "/api/links/reorder",
    init: {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ links }),
    },
    fallbackError: "Failed to save link order",
  });
}

export function toggleLinkPin(id: LinkId, pinned: boolean): Promise<Link> {
  return requestJson({
    url: `/api/links/${id}/pin`,
    schema: linkSchema,
    init: {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pinned }),
    },
    fallbackError: "Failed to update pin state",
  });
}

export function deleteLink(id: LinkId): Promise<void> {
  return requestVoid({
    url: `/api/links/${id}`,
    init: { method: "DELETE" },
    fallbackError: "Failed to delete link",
  });
}
