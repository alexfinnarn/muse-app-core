// Local development server for a Muse TypeScript app (from muse-app-core).
//
// Replaces the Muse runtime pieces this app normally runs on:
//   - Database: a local SQLite file at local-data/app.db, opened through
//     @libsql/client (file: URL) + drizzle-orm/libsql — the same driver
//     family the real Muse runtime uses, so ctx.db() hands the actions
//     a genuine LibSQLDatabase.
//   - Migrations: the drizzle/*.sql files are applied on startup
//     (split on "--> statement-breakpoint", tracked in a
//     __local_migrations table so restarts are no-ops).
//   - Seeding: none built in. If the app has a fake-data seed action,
//     call it from the UI's empty state or POST it to /actions. It only
//     works here: this server sets LOCAL_ALLOW_SEED=1, the hosted Space
//     does not, and the app's privileged seed gate checks LOCAL_ALLOW_SEED.
//   - HTTP: Bun.serve — POST /actions dispatches to server/src/actions.ts
//     using the same envelope as the real SDK client (request:
//     {action, args, actionCallId}; success: {data: <result>};
//     failure: {error: <message>} with a non-2xx status), and everything
//     else is served statically from client/dist (run `bun run build`
//     first, or use `bun run dev` which builds then serves).
//   - ctx: viewer is a local owner; invalidateQueries is a no-op (the
//     browser refetches via React Query after mutations on its own in
//     this app's flow); executePrivileged runs the handlers from
//     server/src/privileged.ts in-process, and like the host refuses a
//     contract the action did not declare in `privileged`;
//     blobs/tool throw a clear "not available locally" error if ever
//     called. ctx.agent is an in-memory FAKE (see makeFakeAgent below):
//     the real client only exists in the Muse runtime, so local tests
//     cover the app's gating/dedupe/polling logic against the fake's
//     deterministic lifecycle — never the real agent's behaviour, which
//     is probe-verified in the live Space. ctx.inference stays
//     not-available locally until an action actually uses it.
//
// Passing locally proves shim behavior only; it is not proof the app
// works inside Muse.
//
// Usage: bun run start [-- port]   (default 5173, or $PORT)
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as schema from "../server/src/schema";
import { applyMigrations } from "./migrate";

// Enables a fake-data seed action. Never set in the hosted Space.
process.env.LOCAL_ALLOW_SEED = "1";
// Local only: if the app has agent-backed actions, they can run in mock
// mode here when they check LOCAL_MOCK_AGENT, so the test suite never
// spawns a real Muse task. The hosted Space never sets this.
process.env.LOCAL_MOCK_AGENT = "1";

const appDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const spaceSlug: string = (() => {
  try {
    return JSON.parse(readFileSync(join(appDir, "space.json"), "utf8")).slug ?? "local";
  } catch {
    return "local";
  }
})();

// Loaded after the env flag is set. "@space/privileged" resolves to the
// file local/gen-privileged.ts writes; run this server with
// --tsconfig-override=local/tsconfig.runtime.json (the package scripts and
// the Playwright config do) so Bun's runtime finds it.
const { Actions } = await import("../server/src/actions");
const { privilegedHandlers } = await import("../server/src/privileged");

const dbDir = process.env.LOCAL_DATA_DIR ?? join(appDir, "local-data");
const dbPath = join(dbDir, "app.db");
const distDir = join(appDir, "client", "dist");

mkdirSync(dbDir, { recursive: true });

const client = createClient({ url: `file:${dbPath}` });
const db = drizzle(client, { schema });

// --- Migrations -------------------------------------------------------------
await applyMigrations(client, join(appDir, "drizzle"), (m) =>
  console.log(`[local] ${m}`),
);

// --- Action context -----------------------------------------------------------
async function executePrivileged(
  actionName: string,
  declared: readonly { name: string }[] | undefined,
  contract: any,
  args: unknown,
): Promise<unknown> {
  const name = contract?.name;
  if (!declared?.some((c) => c.name === name)) {
    throw new Error(
      `action ${actionName} called privileged contract ${String(name)} without declaring it in \`privileged\``,
    );
  }
  const handler = (privilegedHandlers.handlers as Record<string, any>)[name];
  if (typeof handler !== "function") {
    throw new Error(`no privileged handler for ${String(name)}`);
  }
  const result = await handler(contract.request.parse(args));
  return contract.response.parse(result);
}


// --- Fake ctx.agent (local only) -------------------------------------------
// Deterministic stand-in for the Muse runtime's agent client, shaped
// exactly like the SDK types (local/space-sdk/index.d.ts):
//   send/spawnTask(message, { dedupeKey }) -> { ok, taskId, agentId, messageId }
//   status(taskId) -> { taskId, status, finalResponse? }
// Lifecycle: a task is "running" on its first status poll and
// "completed" from the second poll on, with finalResponse echoing the
// request line of the message — enough for the UI's polling loop and
// the Playwright specs to run end to end without a real agent.
// Dedupe mirrors the live probe (Issue #20): a repeat send with the
// same dedupeKey returns the SAME task handle, even after completion.
type FakeTask = {
  taskId: string;
  agentId: string;
  messageId: string;
  message: string;
  polls: number;
};
const fakeTasks = new Map<string, FakeTask>();
const fakeDedupe = new Map<string, string>();
let fakeSeq = 0;

function fakeAgentSend(message: string, options?: { dedupeKey?: string }) {
  const key = options?.dedupeKey;
  if (key && fakeDedupe.has(key)) {
    const task = fakeTasks.get(fakeDedupe.get(key)!)!;
    return { ok: true as const, taskId: task.taskId, agentId: task.agentId, messageId: task.messageId };
  }
  fakeSeq += 1;
  const task: FakeTask = {
    taskId: `fake-task-${fakeSeq}`,
    agentId: "fake-agent",
    messageId: `fake-msg-${fakeSeq}`,
    message,
    polls: 0,
  };
  fakeTasks.set(task.taskId, task);
  if (key) fakeDedupe.set(key, task.taskId);
  return { ok: true as const, taskId: task.taskId, agentId: task.agentId, messageId: task.messageId };
}

function fakeAgentStatus(taskId: string) {
  const task = fakeTasks.get(taskId);
  if (!task) return { taskId, status: "not_found" as const };
  task.polls += 1;
  if (task.polls < 2) return { taskId, status: "running" as const, agentId: task.agentId, messageId: task.messageId };
  const requestLine = task.message.split("\n").find((l) => l.startsWith("Request: ")) ?? "Request: (none)";
  return {
    taskId,
    status: "completed" as const,
    agentId: task.agentId,
    messageId: task.messageId,
    finalResponse: `Fake agent completed: ${requestLine.replace("Request: ", "")}`,
  };
}

function makeCtx(
  invocationId: string,
  actionName: string,
  declared: readonly { name: string }[] | undefined,
): any {
  const notAvailable = (what: string) => () => {
    throw new Error(
      `${what} is provided by the Muse runtime and is not available in the local server. This app does not use it.`,
    );
  };
  return {
    slug: spaceSlug,
    invocationId,
    spaceDir: appDir,
    db: () => db,
    viewer: {
      source: "local",
      authenticated: true,
      spaceSlug: spaceSlug,
      userId: "local",
      ownerUserId: "local",
      isOwner: true,
    },
    blobs: {
      put: notAvailable("ctx.blobs"),
      getUrl: notAvailable("ctx.blobs"),
      delete: notAvailable("ctx.blobs"),
      head: notAvailable("ctx.blobs"),
      list: notAvailable("ctx.blobs"),
    },
    executePrivileged: (contract: unknown, args: unknown) =>
      executePrivileged(actionName, declared, contract, args),
    agent: {
      spawnTask: async (message: string, options?: { dedupeKey?: string }) => fakeAgentSend(message, options),
      send: async (message: string, options?: { dedupeKey?: string }) => fakeAgentSend(message, options),
      status: async (taskId: string) => fakeAgentStatus(taskId),
    },
    inference: { complete: notAvailable("ctx.inference") },
    tool: {},
    emit: (_data: unknown) => {},
    invalidateQueries: (_invalidation?: unknown) => {
      // No host frame to notify locally; React Query refetches on its own.
    },
  };
}

// --- HTTP server ---------------------------------------------------------------
const port = Number(process.argv[2] ?? process.env.PORT ?? 5173);

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function handleAction(req: Request): Promise<Response> {
  let payload: any;
  try {
    payload = await req.json();
  } catch {
    return jsonResponse({ error: "invalid JSON body" }, 400);
  }
  const name = payload?.action;
  const args = payload?.args ?? {};
  const actionCallId =
    payload?.actionCallId ?? req.headers.get("x-request-id") ?? "local";
  if (typeof name !== "string" || !(name in Actions)) {
    return jsonResponse({ error: `unknown action: ${String(name)}` }, 404);
  }
  const def = (Actions as Record<string, any>)[name];
  try {
    const parsedArgs = def.request.parse(args);
    const result = await def.handler(
      makeCtx(String(actionCallId), name, def.privileged),
      parsedArgs,
    );
    const parsedResult = def.response.parse(result);
    return jsonResponse({ data: parsedResult });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[local] action ${name} failed: ${message}`);
    return jsonResponse({ error: message }, 500);
  }
}

const server = Bun.serve({
  // Loopback only: every request is treated as the owner (see makeCtx), so
  // the app must not be reachable from other machines on the network.
  hostname: "127.0.0.1",
  port,
  async fetch(req) {
    const url = new URL(req.url);
    if (req.method === "POST" && url.pathname.endsWith("/actions")) {
      return handleAction(req);
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      return new Response("method not allowed", { status: 405 });
    }
    // Static files from client/dist.
    let rel = url.pathname.replace(/^\/+/, "");
    if (rel === "") rel = "index.html";
    const filePath = join(distDir, rel);
    if (!filePath.startsWith(distDir)) {
      return new Response("not found", { status: 404 });
    }
    const file = Bun.file(filePath);
    if (await file.exists()) {
      return new Response(file);
    }
    // SPA-style fallback for non-asset paths (the app is a single page).
    if (!rel.includes(".")) {
      const index = Bun.file(join(distDir, "index.html"));
      if (await index.exists()) return new Response(index);
    }
    return new Response(
      existsSync(distDir)
        ? "not found"
        : "client/dist is missing — run `bun run build` first (or use `bun run dev`)",
      { status: 404 },
    );
  },
});

console.log(
  `${spaceSlug} (local TS app) on http://localhost:${server.port} — db: ${dbPath}`,
);
