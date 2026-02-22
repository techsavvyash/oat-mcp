#!/usr/bin/env bun

import { readFileSync, readdirSync, statSync, existsSync, unlinkSync } from "fs";
import { join, relative, resolve } from "path";
import { Database } from "bun:sqlite";

// Paths relative to oat-mcp/ root (where this script is run from)
const PROJECT_ROOT = resolve(import.meta.dir, "../..");
const DOCS_PATH = join(PROJECT_ROOT, "oat-library", "docs", "content");
const DB_PATH = join(PROJECT_ROOT, "embeddings.db");

// Google AI Studio (Gemini API) configuration
const API_KEY = process.env.GOOGLE_API_KEY;
const MODEL = "gemini-embedding-001";
const API_URL = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:embedContent`;

interface DocumentChunk {
  id: string;
  content: string;
  metadata: {
    file: string;
    title: string;
    section?: string;
    description?: string;
    type: "component" | "usage" | "other";
  };
}

// Parse frontmatter from markdown
function parseFrontmatter(content: string): {
  metadata: Record<string, string>;
  body: string;
} {
  const frontmatterRegex = /^\+\+\+\n([\s\S]*?)\n\+\+\+\n([\s\S]*)$/;
  const match = content.match(frontmatterRegex);

  if (!match) {
    return { metadata: {}, body: content };
  }

  const [, frontmatter, body] = match;
  const metadata: Record<string, string> = {};

  frontmatter.split("\n").forEach((line) => {
    const [key, ...valueParts] = line.split("=");
    if (key && valueParts.length > 0) {
      const value = valueParts.join("=").trim().replace(/^["']|["']$/g, "");
      metadata[key.trim()] = value;
    }
  });

  return { metadata, body };
}

// Split content into chunks, preserving heading text
function chunkContent(
  content: string,
  maxChunkSize = 1500
): { content: string; heading: string | null }[] {
  const sections = content.split(/(?=^#{1,3}\s)/m);
  const chunks: { content: string; heading: string | null }[] = [];

  for (const section of sections) {
    const headingMatch = section.match(/^#{1,3}\s+(.+)/);
    const heading = headingMatch ? headingMatch[1].trim() : null;

    if (section.length <= maxChunkSize) {
      chunks.push({ content: section.trim(), heading });
    } else {
      const words = section.split(/\s+/);
      let currentChunk = "";

      for (const word of words) {
        if ((currentChunk + " " + word).length > maxChunkSize) {
          if (currentChunk) chunks.push({ content: currentChunk.trim(), heading });
          currentChunk = word;
        } else {
          currentChunk += (currentChunk ? " " : "") + word;
        }
      }
      if (currentChunk) chunks.push({ content: currentChunk.trim(), heading });
    }
  }

  return chunks.filter((chunk) => chunk.content.length > 50);
}

// Recursively get all markdown files
function getAllMarkdownFiles(dir: string, fileList: string[] = []): string[] {
  const files = readdirSync(dir);

  for (const file of files) {
    const filePath = join(dir, file);
    const stat = statSync(filePath);

    if (stat.isDirectory()) {
      getAllMarkdownFiles(filePath, fileList);
    } else if (file.endsWith(".md")) {
      fileList.push(filePath);
    }
  }

  return fileList;
}

// Generate embeddings using Google AI Studio (Gemini API)
async function generateEmbedding(text: string): Promise<number[]> {
  if (!API_KEY) {
    throw new Error("GOOGLE_API_KEY environment variable is required");
  }

  const response = await fetch(`${API_URL}?key=${API_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: `models/${MODEL}`,
      content: { parts: [{ text }] },
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Gemini API error: ${response.status} - ${error}`);
  }

  const data = await response.json() as any;

  if (data.embedding?.values) {
    return data.embedding.values;
  }

  throw new Error("Failed to generate embedding");
}

// Convert embedding array to blob for storage
function embeddingToBlob(embedding: number[]): Buffer {
  const buffer = Buffer.allocUnsafe(embedding.length * 4);
  for (let i = 0; i < embedding.length; i++) {
    buffer.writeFloatLE(embedding[i], i * 4);
  }
  return buffer;
}

// Initialize SQLite database
function initializeDatabase(dbPath: string): Database {
  if (existsSync(dbPath)) {
    console.log("  Removing old database...");
    unlinkSync(dbPath);
  }

  const db = new Database(dbPath);

  db.exec(`
    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      content TEXT NOT NULL,
      file TEXT NOT NULL,
      title TEXT NOT NULL,
      section TEXT,
      description TEXT,
      type TEXT NOT NULL,
      embedding BLOB NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_type ON documents(type);
    CREATE INDEX IF NOT EXISTS idx_file ON documents(file);
    CREATE INDEX IF NOT EXISTS idx_title ON documents(title);
  `);

  console.log("  Created SQLite database with documents table");
  return db;
}

// Main function
async function main() {
  console.log("OAT Documentation Embedding Generator (SQLite + Bun)\n");

  if (!existsSync(DOCS_PATH)) {
    console.error(`Documentation not found at: ${DOCS_PATH}`);
    console.error("Clone the OAT library first:");
    console.error("  git clone https://github.com/knadh/oat.git oat-library");
    process.exit(1);
  }

  console.log("Initializing SQLite database...");
  const db = initializeDatabase(DB_PATH);

  console.log("\nFinding markdown files...");
  const markdownFiles = getAllMarkdownFiles(DOCS_PATH);
  console.log(`  Found ${markdownFiles.length} markdown files\n`);

  const allChunks: DocumentChunk[] = [];
  let chunkId = 0;

  console.log("Processing documentation files:");
  for (const filePath of markdownFiles) {
    const relativePath = relative(DOCS_PATH, filePath);
    console.log(`  - ${relativePath}`);

    const content = readFileSync(filePath, "utf-8");
    const { metadata, body } = parseFrontmatter(content);

    let type: "component" | "usage" | "other" = "other";
    if (filePath.includes("/components/")) type = "component";
    else if (filePath.includes("usage.md")) type = "usage";

    const cleanedBody = body
      .replace(/\{%\s*demo\(\)\s*%\}/g, "")
      .replace(/\{%\s*end\s*%\}/g, "");

    const chunks = chunkContent(cleanedBody);
    const title = metadata.title || relativePath;
    const description = metadata.description || undefined;

    for (let i = 0; i < chunks.length; i++) {
      allChunks.push({
        id: `chunk_${String(chunkId++).padStart(4, "0")}`,
        content: chunks[i].content,
        metadata: { file: relativePath, title, section: chunks[i].heading || undefined, description, type },
      });
    }
  }

  console.log(`\nCreated ${allChunks.length} documentation chunks\n`);

  console.log("Generating embeddings with Gemini and storing in SQLite:");

  const insertStmt = db.prepare(
    "INSERT INTO documents (id, content, file, title, section, description, type, embedding) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
  );

  let processed = 0;
  for (const chunk of allChunks) {
    const sectionLabel = chunk.metadata.section
      ? `${chunk.metadata.title} - ${chunk.metadata.section}`
      : chunk.metadata.title;
    const text = `${sectionLabel}: ${chunk.content}`;
    const embedding = await generateEmbedding(text);

    insertStmt.run(
      chunk.id,
      chunk.content,
      chunk.metadata.file,
      chunk.metadata.title,
      chunk.metadata.section || null,
      chunk.metadata.description || null,
      chunk.metadata.type,
      embeddingToBlob(embedding)
    );

    processed++;
    if (processed % 5 === 0 || processed === allChunks.length) {
      console.log(`  Processed ${processed}/${allChunks.length} chunks`);
    }

    // Rate limiting
    if (processed < allChunks.length) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }

  db.close();

  console.log("\nEmbedding generation complete!");
  console.log(`  Database: ${DB_PATH}`);
  console.log(`  Total vectors: ${allChunks.length}`);
  console.log(`  Database size: ${(statSync(DB_PATH).size / 1024).toFixed(2)} KB`);
}

main().catch((error) => {
  console.error("\nError:", error.message);
  process.exit(1);
});
