import { existsSync } from "node:fs";
import type { NextConfig } from "next";

// Tessera's website, built into public/ by `npm run site`. Without it, / shows the workbench.
const hasSite = existsSync("public/index.html");

// Where Tessera's demo merchant agents are hosted (devnet). The Market reaches them through this server.
const AGENTS = (process.env.TESSERA_AGENTS_URL?.trim() || "https://tessera-agents.onrender.com").replace(/\/+$/, "");

// The policy Tessera's site ships with (tessera/apps/web/vercel.json).
const SITE_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self'; connect-src 'self' https: wss:; frame-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none'";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Do not let `next dev` write an AGENTS.md file into the project.
  agentRules: false,
  // The engine reads recorded responses from disk in replay mode; ship them with the server bundle.
  outputFileTracingIncludes: {
    "/api/**": ["./fixtures/recorded/**/*"],
  },
  async rewrites() {
    return {
      beforeFiles: [{ source: "/", destination: hasSite ? "/index.html" : "/workbench" }],
      afterFiles: [{ source: "/hosted-agents/:path*", destination: `${AGENTS}/:path*` }],
      fallback: [],
    };
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Tessera's deck pages frame their own slides; nobody else may frame anything.
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
        ],
      },
      ...(hasSite ? ["/", "/index.html"].map((source) => ({ source, headers: [{ key: "Content-Security-Policy", value: SITE_CSP }] })) : []),
    ];
  },
};

export default nextConfig;
