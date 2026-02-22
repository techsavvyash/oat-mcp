import { z } from "zod";
import { type ToolMetadata, type InferSchema } from "xmcp";
import Database from "better-sqlite3";
import * as path from "path";

const DB_PATH = path.join(process.cwd(), "embeddings.db");

export const schema = {
  componentName: z
    .string()
    .describe("The component name to get examples for (case-insensitive, e.g., 'Button', 'Modal', 'Table')"),
};

export const metadata: ToolMetadata = {
  name: "get_component_examples",
  description:
    "Extract just the code examples/snippets from a specific OAT UI component's documentation. Zero API cost — reads directly from the local database. Returns code blocks with their language and surrounding context.",
  annotations: {
    title: "Get OAT Component Examples",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
  },
};

export default async function getComponentExamples({
  componentName,
}: InferSchema<typeof schema>) {
  const db = new Database(DB_PATH, { readonly: true });

  const rows = db
    .prepare(
      "SELECT content, section FROM documents WHERE LOWER(title) = LOWER(?) ORDER BY id"
    )
    .all(componentName) as Array<{ content: string; section: string | null }>;
  db.close();

  if (rows.length === 0) {
    return `No documentation found for "${componentName}". Use list_components to see available components.`;
  }

  const codeBlockRegex = /```(\w*)\n([\s\S]*?)```/g;
  const examples: { language: string; code: string; context: string | null }[] = [];

  for (const row of rows) {
    let match;
    while ((match = codeBlockRegex.exec(row.content)) !== null) {
      examples.push({
        language: match[1] || "text",
        code: match[2].trim(),
        context: row.section || null,
      });
    }
  }

  return JSON.stringify({ componentName, examplesCount: examples.length, examples }, null, 2);
}
