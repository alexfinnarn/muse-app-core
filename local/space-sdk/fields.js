// Local shim for @hatch/space-sdk/fields.
//
// The real SDK exports `actionFields` as a Bun macro: at bundle time it
// reads the app's Actions type and produces, per action and request
// field, the HTML field attributes ({ name }) the host uses for form
// autofill/field naming. Locally the attributes are cosmetic (the app's
// inputs carry their own id/label wiring), so this macro approximates
// the real one: it parses server/src/actions.ts for defineAction names
// and their top-level request keys and returns plain { name: "<field>" }
// objects. If parsing fails it returns {} and spreads simply add
// nothing — the local UI is unaffected either way.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function actionFields() {
  try {
    const path = join(process.cwd(), "server/src/actions.ts");
    if (!existsSync(path)) return {};
    const src = readFileSync(path, "utf8");
    const out = {};
    const actionRe = /(\w+):\s*defineAction\(\{/g;
    let m;
    while ((m = actionRe.exec(src)) !== null) {
      const name = m[1];
      const rest = src.slice(m.index, m.index + 4000);
      const reqMatch = rest.match(/request:\s*z\.object\(\{([\s\S]*?)\}\)/);
      const fields = {};
      if (reqMatch) {
        for (const fm of reqMatch[1].matchAll(/^\s*(\w+):/gm)) {
          fields[fm[1]] = { name: fm[1] };
        }
      }
      out[name] = fields;
    }
    return out;
  } catch {
    return {};
  }
}
