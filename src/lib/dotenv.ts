// Minimal .env loader for the CLI and the MCP server (Next.js loads .env itself). Real env vars win.
import fs from "node:fs";
import path from "node:path";

export function loadDotEnv(dir = process.cwd()) {
  let text: string;
  try {
    text = fs.readFileSync(path.join(dir, ".env"), "utf8");
  } catch {
    return;
  }
  for (const line of text.split(/\r?\n/)) {
    if (line.trim().startsWith("#")) continue;
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m) continue;
    const v = m[2].replace(/^["']|["']$/g, "");
    if (process.env[m[1]] === undefined && v !== "") process.env[m[1]] = v;
  }
}
