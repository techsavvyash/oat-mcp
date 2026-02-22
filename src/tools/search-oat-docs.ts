import { z } from "zod";
import { type ToolMetadata, type InferSchema } from "xmcp";
import Database from "better-sqlite3";
import * as dotenv from "dotenv";
import * as path from "path";

dotenv.config({ path: path.resolve(__dirname, "../.env") });

const DB_PATH = path.join(process.cwd(), "embeddings.db");
const MODEL = "gemini-embedding-001";
const API_URL = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:embedContent`;

function cosineSimilarity(a: number[], b: number[]): number {
  const dotProduct = a.reduce((sum, val, i) => sum + val * b[i], 0);
  const magnitudeA = Math.sqrt(a.reduce((sum, val) => sum + val * val, 0));
  const magnitudeB = Math.sqrt(b.reduce((sum, val) => sum + val * val, 0));
  return dotProduct / (magnitudeA * magnitudeB);
}

function blobToEmbedding(blob: Buffer | Uint8Array): number[] {
  const buf = Buffer.from(blob);
  const embedding: number[] = [];
  for (let i = 0; i < buf.length; i += 4) {
    embedding.push(buf.readFloatLE(i));
  }
  return embedding;
}

async function generateQueryEmbedding(query: string): Promise<number[]> {
  const API_KEY = process.env.GOOGLE_API_KEY;
  if (!API_KEY) throw new Error("GOOGLE_API_KEY environment variable is required");

  const response = await fetch(`${API_URL}?key=${API_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: `models/${MODEL}`,
      content: { parts: [{ text: query }] },
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Gemini API error: ${response.status} - ${error}`);
  }

  const data = (await response.json()) as any;
  if (data.embedding?.values) return data.embedding.values;
  throw new Error("No embeddings returned from Gemini API");
}

export const schema = {
  query: z.string().describe("What to search for (e.g. 'button variants', 'form validation', 'responsive grid')"),
  limit: z.number().min(1).max(20).default(5).optional().describe("Max results to return"),
  componentType: z.enum(["component", "usage", "other", "all"]).default("all").optional().describe("Filter by doc type"),
  minScore: z.number().min(0).max(100).default(60).optional().describe("Minimum relevance score 0-100"),
};

export const metadata: ToolMetadata = {
  name: "search_oat_docs",
  description:
    "Search OAT UI library documentation using semantic search. Returns relevant component examples, usage patterns, and styling info. Use this whenever the user asks about OAT components, how to implement UI features, or needs HTML/CSS examples from the OAT library.",
  annotations: {
    title: "Search OAT UI Docs",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
  },
};

export default async function searchOatDocs({
  query,
  limit = 5,
  componentType = "all",
  minScore = 60,
}: InferSchema<typeof schema>) {
  const db = new Database(DB_PATH, { readonly: true });
  const queryEmbedding = await generateQueryEmbedding(query);

  let sql = "SELECT id, content, file, title, section, type, embedding FROM documents";
  const params: any[] = [];
  if (componentType !== "all") {
    sql += " WHERE type = ?";
    params.push(componentType);
  }

  const rows = db.prepare(sql).all(...params) as Array<{
    id: string; content: string; file: string; title: string;
    section: string | null; type: string; embedding: Buffer;
  }>;

  const results = rows
    .map((row) => ({
      ...row,
      similarity: cosineSimilarity(queryEmbedding, blobToEmbedding(row.embedding)),
    }))
    .filter((r) => r.similarity * 100 >= minScore)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, limit)
    .map((r, i) => ({
      rank: i + 1,
      title: r.title,
      file: r.file,
      type: r.type,
      section: r.section || undefined,
      content: r.content,
      relevanceScore: Math.round(r.similarity * 100),
    }));

  db.close();

  if (results.length === 0) {
    return `No results found for "${query}" with minScore ${minScore}. Try lowering minScore or using different terms.`;
  }

  return JSON.stringify({ query, resultsCount: results.length, results }, null, 2);
}
