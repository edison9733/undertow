// Runs the few Express routes of Tessera's fact check (tessera/apps/agents/src/factcheck-routes.ts) inside a
// Next.js route handler, so the site, the checks and the workbench are one deploy. It covers exactly what
// those routes use: get and post with middleware, :params, the query, a JSON body, and a one-shot answer.

import "server-only";

type Handler = (req: any, res: any, next: (err?: unknown) => void) => unknown;
type Route = { method: string; parts: string[]; handlers: Handler[] };

export class ExpressRoutes {
  private routes: Route[] = [];

  get = (path: string, ...handlers: Handler[]) => this.add("GET", path, handlers);
  post = (path: string, ...handlers: Handler[]) => this.add("POST", path, handlers);

  private add(method: string, path: string, handlers: Handler[]) {
    this.routes.push({ method, parts: path.split("/"), handlers });
    return this;
  }

  /** The route's answer, or null when no route matches. */
  async handle(req: Request, body: unknown): Promise<Response | null> {
    const url = new URL(req.url);
    const parts = url.pathname.split("/");
    const route = this.routes.find((r) => r.method === req.method && r.parts.length === parts.length && r.parts.every((p, i) => p.startsWith(":") || p === parts[i]));
    if (!route) return null;
    const params: Record<string, string> = {};
    route.parts.forEach((p, i) => {
      if (p.startsWith(":")) params[p.slice(1)] = decoded(parts[i] ?? "");
    });

    return new Promise<Response>((resolve, reject) => {
      const headers = new Headers({ "cache-control": "no-store" });
      const closed = new Set<() => void>();
      let status = 200;
      const res = {
        headersSent: false,
        writableEnded: false,
        status(code: number) {
          status = code;
          return res;
        },
        type(t: string) {
          headers.set("content-type", `${t}; charset=utf-8`);
          return res;
        },
        setHeader(k: string, v: string) {
          headers.set(k, v);
          return res;
        },
        send(text: string) {
          if (res.headersSent) return res;
          res.headersSent = res.writableEnded = true;
          resolve(new Response(text, { status, headers }));
          return res;
        },
        on(event: string, fn: () => void) {
          if (event === "close") closed.add(fn);
          return res;
        },
        off(_event: string, fn: () => void) {
          closed.delete(fn);
          return res;
        },
      };
      // The caller hung up: the route stops its work, and there is nobody left to answer.
      req.signal.addEventListener("abort", () => {
        for (const fn of [...closed]) fn();
        resolve(new Response(null, { status: 499 }));
      });
      const request = { params, query: Object.fromEntries(url.searchParams), body, headers: req.headers };
      const run = (i: number, err?: unknown): void => {
        const h = route.handlers[i];
        if (err || !h) return reject(err ?? new Error("the route gave no answer"));
        Promise.resolve(h(request, res, (e) => run(i + 1, e))).catch(reject);
      };
      run(0);
    });
  }
}

function decoded(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}
