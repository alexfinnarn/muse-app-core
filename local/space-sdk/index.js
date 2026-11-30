// Local shim for the server entry of @hatch/space-sdk.
//
// Mirrors the real SDK's runtime contract for the parts this app uses:
//   defineAction(spec) -> { __brand: "@hatch/space-sdk/action/v1", request,
//                           response, description?, privileged?, handler }
//   z                  -> re-exported from zod (same as the real SDK)
//   definePrivilegedContracts / definePrivilegedHandlers -> contract
//                        descriptors keyed by name, and their host
//                        handlers (see server/src/privileged.ts). The
//                        local server runs the handlers in-process for
//                        ctx.executePrivileged.
// Everything else the real SDK exports (inference error brand, tool
// schemas) is stubbed only where needed for types; this app imports none
// of it at runtime.
import { z } from "zod";

export { z };

export const ACTION_BRAND = "@hatch/space-sdk/action/v1";

export function defineAction(spec) {
  if (!spec || typeof spec !== "object") {
    throw new Error("defineAction: spec must be an object");
  }
  if (!spec.request || !spec.response) {
    throw new Error("defineAction: spec.request and spec.response are required");
  }
  if (typeof spec.handler !== "function") {
    throw new Error("defineAction: spec.handler must be a function");
  }
  return {
    __brand: ACTION_BRAND,
    request: spec.request,
    response: spec.response,
    description: spec.description,
    privileged: spec.privileged,
    handler: spec.handler,
  };
}

export function isAction(value) {
  return (
    typeof value === "object" &&
    value !== null &&
    value.__brand === ACTION_BRAND &&
    typeof value.handler === "function"
  );
}

export const PRIVILEGED_CONTRACT_BRAND = "@hatch/space-sdk/privileged-contract/v1";

export function definePrivilegedContracts(specs) {
  const contracts = {};
  for (const [name, spec] of Object.entries(specs)) {
    if (!spec?.request || !spec?.response) {
      throw new Error(`definePrivilegedContracts: ${name} needs request and response`);
    }
    contracts[name] = {
      __brand: PRIVILEGED_CONTRACT_BRAND,
      name,
      request: spec.request,
      response: spec.response,
      capabilities: spec.capabilities,
      timeoutMs: spec.timeoutMs,
    };
  }
  return contracts;
}

export function definePrivilegedHandlers(contracts, handlers) {
  for (const name of Object.keys(contracts)) {
    if (typeof handlers[name] !== "function") {
      throw new Error(`definePrivilegedHandlers: missing handler for ${name}`);
    }
  }
  return { contracts, handlers };
}
