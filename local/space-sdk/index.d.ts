// Type declarations for the local @hatch/space-sdk shim (server entry).
// Modeled on the real SDK's dist/index.d.ts + dist/server-contract.d.ts,
// trimmed to the surface this app (and its local server) uses.
import type { LibSQLDatabase } from "drizzle-orm/libsql";
import { z } from "zod";

export { z };

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

/** Portable typed drizzle-orm DB surface (same Pick as the real SDK). */
export type SpaceDb<
  TSchema extends Record<string, unknown> = Record<string, never>,
> = Pick<
  LibSQLDatabase<TSchema>,
  "select" | "insert" | "update" | "delete" | "run" | "all" | "get" | "batch"
>;

export type SpaceDbAccessor = <
  TSchema extends Record<string, unknown> = Record<string, never>,
>() => SpaceDb<TSchema>;

export type LocalViewer = {
  source: "local";
  authenticated: true;
  spaceSlug: string;
  userId: string;
  ownerUserId: string;
  isOwner: boolean;
  delegate?: "agent" | "schedule";
};

export type CloudflareViewer = {
  source: "cloudflare";
  authenticated: true;
  shareId: string;
  spaceSlug: string;
  spaceId?: string;
  isOwner: boolean;
  tokenExpiresAt: number;
  tokenId: string;
};

export type Viewer = LocalViewer | CloudflareViewer;

export type BlobPutData = string | ArrayBuffer | ArrayBufferView | Blob;
export interface BlobPutOptions {
  readonly contentType?: string;
  readonly public?: boolean;
}
export interface BlobUrlOptions {
  readonly expiresInSeconds?: number;
  readonly public?: boolean;
}
export interface BlobMetadata {
  readonly key: string;
  readonly contentType: string;
  readonly size: number;
  readonly sizeBytes: number;
  readonly etag: string;
  readonly visibility: "private" | "public";
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly public: boolean;
}
export interface BlobClient {
  put(key: string, data: BlobPutData, options?: BlobPutOptions): Promise<void>;
  getUrl(key: string, options?: BlobUrlOptions): Promise<string>;
  delete(key: string): Promise<void>;
  head(key: string): Promise<BlobMetadata | null>;
  list(prefix?: string): Promise<BlobMetadata[]>;
}

export declare const PRIVILEGED_CONTRACT_BRAND: "@hatch/space-sdk/privileged-contract/v1";
export interface PrivilegedContract<
  Name extends string = string,
  Req extends z.ZodType = z.ZodType,
  Res extends z.ZodType = z.ZodType,
> {
  readonly __brand: typeof PRIVILEGED_CONTRACT_BRAND;
  readonly name: Name;
  readonly request: Req;
  readonly response: Res;
  readonly capabilities?: readonly string[];
  readonly timeoutMs?: number;
}
export interface PrivilegedContractSpec<
  Req extends z.ZodType = z.ZodType,
  Res extends z.ZodType = z.ZodType,
> {
  readonly request: Req;
  readonly response: Res;
  readonly capabilities?: readonly string[];
  readonly timeoutMs?: number;
}
export type PrivilegedContracts<S extends Record<string, PrivilegedContractSpec>> = {
  readonly [K in keyof S & string]: PrivilegedContract<K, S[K]["request"], S[K]["response"]>;
};
export declare function definePrivilegedContracts<
  const S extends Record<string, PrivilegedContractSpec>,
>(specs: S): PrivilegedContracts<S>;
export type PrivilegedHandlerMap<C extends Record<string, PrivilegedContract>> = {
  readonly [K in keyof C]: (
    args: PrivilegedRequest<C[K]>,
    // The real SDK accepts sync or async handlers (the hosted Space's
    // privileged.ts uses non-async handlers); the shim mirrors that.
  ) => Promise<PrivilegedResponse<C[K]>> | PrivilegedResponse<C[K]>;
};
export interface PrivilegedHandlers<C extends Record<string, PrivilegedContract>> {
  readonly contracts: C;
  readonly handlers: PrivilegedHandlerMap<C>;
}
export declare function definePrivilegedHandlers<
  C extends Record<string, PrivilegedContract>,
>(contracts: C, handlers: PrivilegedHandlerMap<C>): PrivilegedHandlers<C>;
export type PrivilegedRequest<C extends PrivilegedContract> = z.infer<C["request"]>;
export type PrivilegedResponse<C extends PrivilegedContract> = z.infer<C["response"]>;
export interface PrivilegedExecutor {
  executePrivileged<C extends PrivilegedContract>(
    contract: C,
    args: PrivilegedRequest<C>,
  ): Promise<PrivilegedResponse<C>>;
}

/** Runtime-neutral context fields available to portable Space actions. */
export interface PortableCtx extends PrivilegedExecutor {
  readonly slug: string;
  readonly invocationId: string;
  readonly spaceDir: string;
  readonly db: SpaceDbAccessor;
  readonly viewer?: Viewer;
  readonly blobs: BlobClient;
}

export type SpaceQueryKey = readonly JsonValue[];
export interface SpaceQueryInvalidation {
  readonly queryKey: SpaceQueryKey;
}
export interface SpaceQueryInvalidationBatch {
  readonly queryKeys: readonly SpaceQueryKey[];
}
export type SpaceQueryInvalidationInput =
  | SpaceQueryKey
  | SpaceQueryInvalidation
  | SpaceQueryInvalidationBatch;

export interface AgentSendOptions {
  readonly expectsAction?: string;
  readonly dedupeKey?: string;
  readonly allowParallel?: boolean;
}
export type AgentSendResult =
  | { ok: true; taskId: string; agentId: string; messageId: string }
  | { ok: false; error: string };
export interface AgentStatusResult {
  readonly taskId: string;
  readonly status: "queued" | "running" | "completed" | "failed" | "not_found";
  readonly agentStatus?: string;
  readonly agentId?: string;
  readonly messageId?: string;
  readonly finalResponse?: string;
  readonly failureReason?: string;
}
export interface AgentClient {
  spawnTask(message: string, options?: AgentSendOptions): Promise<AgentSendResult>;
  send(message: string, options?: AgentSendOptions): Promise<AgentSendResult>;
  status(taskId: string): Promise<AgentStatusResult>;
}

export interface InferenceImageInput {
  readonly dataBase64: string;
  readonly mimeType?: "image/jpeg" | "image/png";
  readonly filename?: string;
  readonly caption?: string;
}
export interface InferenceCompleteOptions<T extends z.ZodType = z.ZodType> {
  readonly schema: T;
  readonly timeout_secs?: number;
  readonly system?: string;
  readonly images?: readonly InferenceImageInput[];
}
export interface InferenceClient {
  complete<T extends z.ZodType>(
    prompt: string,
    options: InferenceCompleteOptions<T>,
  ): Promise<z.infer<T>>;
}

export interface SpaceToolClient {
  [key: string]: unknown;
}

/** Per-invocation context passed to every action handler. */
export interface Ctx extends PortableCtx {
  readonly agent: AgentClient;
  readonly inference: InferenceClient;
  readonly tool: SpaceToolClient;
  emit(data: JsonValue): void;
  invalidateQueries(invalidation?: SpaceQueryInvalidationInput): void;
}

export declare const ACTION_BRAND: "@hatch/space-sdk/action/v1";

export interface ActionDefinition<
  TCtx extends PortableCtx = PortableCtx,
  Req extends z.ZodType = z.ZodType,
  Res extends z.ZodType = z.ZodType,
> {
  readonly __brand: typeof ACTION_BRAND;
  readonly request: Req;
  readonly response: Res;
  readonly description?: string;
  readonly privileged?: readonly PrivilegedContract[];
  readonly handler: (ctx: TCtx, args: z.infer<Req>) => Promise<z.infer<Res>>;
}

export type ActionFactoryInput<
  TCtx extends PortableCtx,
  Req extends z.ZodType,
  Res extends z.ZodType,
> = {
  request: Req;
  response: Res;
  description?: string;
  privileged?: readonly PrivilegedContract[];
  handler: (ctx: TCtx, args: z.infer<Req>) => Promise<z.infer<Res>>;
};

export declare function isAction(
  value: unknown,
): value is ActionDefinition<Ctx>;

export declare const defineAction: <
  Req extends z.ZodType,
  Res extends z.ZodType,
>(
  spec: ActionFactoryInput<Ctx, Req, Res>,
) => ActionDefinition<Ctx, Req, Res>;

export type ActionsModuleFor<TCtx extends PortableCtx> = Record<
  string,
  Omit<ActionDefinition<TCtx>, "handler"> & {
    handler: (ctx: TCtx, args: any) => Promise<any>;
  }
>;

export type ActionsModule = ActionsModuleFor<Ctx>;

export type ActionRequest<
  A extends { request: z.ZodType },
> = z.infer<A["request"]>;
export type ActionResponse<
  A extends { response: z.ZodType },
> = z.infer<A["response"]>;
