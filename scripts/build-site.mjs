// Builds Tessera's website (tessera/apps/web) and copies it into public/, so one Next.js deploy serves
// everything: Tessera's site at /, its fact check at /api/factcheck/* and Undertow's workbench at
// /workbench (next.config.ts). Run by `npm run build:all`, and by Vercel through `vercel-build`.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const tessera = `${root}tessera`;
const npm = (args, env = {}) => execFileSync("npm", args, { cwd: tessera, stdio: "inherit", env: { ...process.env, ...env } });

if (!existsSync(`${tessera}/node_modules/vite`)) npm(["ci", "--include=dev", "--no-audit", "--no-fund"]);

// Both values end up in the browser, so neither is ever a secret. The checks run on this deploy; the
// Market's demo agents are reached through the /hosted-agents rewrite.
npm(["run", "build:web"], { VITE_FACTCHECK_URL: "same-origin", VITE_AGENTS_URL: "/hosted-agents" });

rmSync(`${root}public`, { recursive: true, force: true });
cpSync(`${tessera}/apps/web/dist`, `${root}public`, { recursive: true });
console.log("Tessera's website is in public/");
