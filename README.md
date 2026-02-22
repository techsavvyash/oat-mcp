# OAT UI Library MCP Server

An [MCP (Model Context Protocol)](https://modelcontextprotocol.io/) server that provides AI assistants with searchable access to the [OAT UI](https://github.com/knadh/oat) component library documentation. Built with [xmcp](https://xmcp.dev/docs).

OAT is a tiny, zero-dependency, semantic HTML + CSS component library. This MCP server indexes all 22 components and documentation pages into a SQLite database with Gemini-generated embeddings, enabling both semantic search and zero-cost deterministic lookups.

## Components Available

Accordion, Alert, Badge, Button, Card, Dialog, Dropdown, Form elements, Grid, Meter, Progress, Sidebar, Skeleton, Spinner, Switch, Table, Tabs, Toast, Tooltip, Typography, Utils and helpers — plus usage guides and customization docs.

## Tools

The server exposes 4 tools:

| Tool | Cost | Description |
|------|------|-------------|
| `search_oat_docs` | API call | Semantic search over all documentation using Gemini embeddings |
| `list_components` | Free | List all available components and doc pages |
| `get_component_doc` | Free | Get full documentation for a component by name |
| `get_component_examples` | Free | Extract just the code examples from a component's docs |

### `search_oat_docs`

Semantic search powered by Gemini embeddings and cosine similarity. Use this when you don't know the exact component name or want to find documentation by concept.

**Parameters:**
- `query` (required) — Search query (e.g. "responsive grid", "form validation", "dark mode")
- `limit` — Max results (default: 5, max: 20)
- `componentType` — Filter: `"component"`, `"usage"`, `"other"`, or `"all"` (default)
- `minScore` — Minimum relevance 0-100 (default: 60)

### `list_components`

Zero-cost listing of all indexed components. Use this to discover what's available.

**Parameters:**
- `type` (optional) — Filter: `"component"`, `"usage"`, `"other"`, or `"all"` (default)

### `get_component_doc`

Zero-cost full documentation retrieval by component name (case-insensitive).

**Parameters:**
- `componentName` (required) — e.g. `"Button"`, `"Grid"`, `"Form elements"`

### `get_component_examples`

Zero-cost extraction of just the code snippets from a component's documentation.

**Parameters:**
- `componentName` (required) — e.g. `"Button"`, `"Card"`, `"Table"`

## Setup

### Prerequisites

- [Node.js](https://nodejs.org/) >= 20
- [Bun](https://bun.sh/) (for embedding generation)
- A [Google AI Studio](https://aistudio.google.com/) API key (for embedding generation and semantic search)

### Installation

```bash
# Clone the repo
git clone https://github.com/techsavvyash/oat-mcp.git
cd oat-mcp

# Install dependencies
npm install

# Clone the OAT library docs (needed for embedding generation)
git clone https://github.com/knadh/oat.git oat-library
```

### Environment Variables

Create a `.env` file:

```bash
GOOGLE_API_KEY=your_gemini_api_key_here
```

### Generate Embeddings

This processes all OAT markdown docs, chunks them, generates Gemini embeddings, and stores everything in `embeddings.db`:

```bash
npm run generate-embeddings
```

This uses Bun to run the script (for `bun:sqlite`). It takes ~30 seconds and produces ~53 chunks from 27 markdown files.

### Build & Run

```bash
# Development (hot reload)
npm run dev

# Production build
npm run build

# Start production server
npm run start
```

## Adding to Claude Code

### Via stdio (recommended)

```bash
claude mcp add oat-ui-library -- npx xmcp start --stdio
```

Or add to your Claude Code MCP config:

```json
{
  "mcpServers": {
    "oat-ui-library": {
      "command": "npx",
      "args": ["xmcp", "start", "--stdio"],
      "cwd": "/path/to/oat-mcp"
    }
  }
}
```

### Via HTTP

Start the server:

```bash
npm run dev
# or
npm run start
```

Then configure Claude Code to connect to `http://127.0.0.1:3001/mcp`.

## Project Structure

```
oat-mcp/
  src/
    tools/
      search-oat-docs.ts      # Semantic search (Gemini API)
      list-components.ts       # List all components (SQLite)
      get-component-doc.ts     # Full doc by name (SQLite)
      get-component-examples.ts # Code examples by name (SQLite)
    scripts/
      generate-embeddings.ts   # Embedding pipeline (Bun + Gemini)
  oat-library/                 # Cloned OAT docs (git-ignored)
  embeddings.db                # SQLite database (git-ignored)
  xmcp.config.ts               # xmcp framework config
  package.json
  .env                         # API keys (git-ignored)
```

## Architecture

- **Runtime**: xmcp tools run on Node.js (via xmcp's rspack bundler). The embedding script runs on Bun (for `bun:sqlite`).
- **Storage**: SQLite database with 768-dimension Gemini embedding vectors stored as BLOBs. Indexed by title, type, and file.
- **Search**: Query embeddings generated at request time via Gemini API, compared using cosine similarity against stored vectors.
- **Deterministic tools**: `list_components`, `get_component_doc`, and `get_component_examples` query SQLite directly with zero API cost.

## License

MIT
