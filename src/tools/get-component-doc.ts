import { z } from "zod";
import { type ToolMetadata, type InferSchema } from "xmcp";
import Database from "better-sqlite3";
import * as path from "path";

const DB_PATH = path.join(process.cwd(), "embeddings.db");

export const schema = {
  componentName: z
    .string()
    .describe("The component name to look up (case-insensitive, e.g., 'Button', 'Modal', 'Table')"),
};

export const metadata: ToolMetadata = {
  name: "get_component_doc",
  description:
    "Get the full documentation for a specific OAT UI component by name. Zero API cost — reads directly from the local database. Returns all documentation chunks in order with section headings.",
  annotations: {
    title: "Get OAT Component Doc",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
  },
};

export default async function getComponentDoc({
  componentName,
}: InferSchema<typeof schema>) {
  const db = new Database(DB_PATH, { readonly: true });

  const rows = db
    .prepare(
      "SELECT id, content, file, title, section, description, type FROM documents WHERE LOWER(title) = LOWER(?) ORDER BY id"
    )
    .all(componentName) as Array<{
    id: string; content: string; file: string; title: string;
    section: string | null; description: string | null; type: string;
  }>;
  db.close();

  if (rows.length === 0) {
    return `No documentation found for "${componentName}". Use list_components to see available components.`;
  }

  const doc = {
    title: rows[0].title,
    file: rows[0].file,
    type: rows[0].type,
    description: rows[0].description || undefined,
    sections: rows.map((r) => ({
      section: r.section || "Introduction",
      content: r.content,
    })),
  };

  return JSON.stringify(doc, null, 2);
}
