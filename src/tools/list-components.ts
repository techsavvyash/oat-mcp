import { z } from "zod";
import { type ToolMetadata, type InferSchema } from "xmcp";
import Database from "better-sqlite3";
import * as path from "path";

const DB_PATH = path.join(process.cwd(), "embeddings.db");

export const schema = {
  type: z
    .enum(["component", "usage", "other", "all"])
    .default("all")
    .optional()
    .describe("Filter by doc type: 'component', 'usage', 'other', or 'all'"),
};

export const metadata: ToolMetadata = {
  name: "list_components",
  description:
    "List all available OAT UI components and documentation pages. Zero API cost — reads directly from the local database. Use this to discover what components are available before searching for details.",
  annotations: {
    title: "List OAT Components",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
  },
};

export default async function listComponents({
  type = "all",
}: InferSchema<typeof schema>) {
  const db = new Database(DB_PATH, { readonly: true });

  let sql = "SELECT DISTINCT title, file, type, description FROM documents";
  const params: any[] = [];
  if (type !== "all") {
    sql += " WHERE type = ?";
    params.push(type);
  }
  sql += " ORDER BY title";

  const rows = db.prepare(sql).all(...params) as Array<{
    title: string; file: string; type: string; description: string | null;
  }>;
  db.close();

  // Deduplicate by title (multiple chunks per component)
  const seen = new Set<string>();
  const components = rows.filter((r) => {
    const key = r.title.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return JSON.stringify({ count: components.length, components }, null, 2);
}
