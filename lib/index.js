/**
 * dsh-deepseek-quota — host half.
 *
 * Registers one exact HTTP route on the dsh web server:
 *
 *   GET /api/deepseek-balance
 *
 * which resolves the DeepSeek API key through the credentials seam
 * (the same `DEEPSEEK_API_KEY` reference the llm-deepseek adapter uses),
 * calls DeepSeek's public `/user/balance` endpoint, and forwards the
 * provider's JSON response verbatim (status code included). Local failures
 * (missing key, unreachable endpoint) return a small `{ ok, error, message }`
 * envelope the browser widget renders.
 *
 * The API key never leaves the host: the browser only ever talks to this
 * route, and the key itself is resolved per request through `ctx.credentials`.
 */
import { credentialRef } from "@deepseek-ai/dsh-credentials";

const name = "dsh-deepseek-quota";
const inject = ["credentials", "webServer"];

const PUBLIC_BASE_URL = "https://api.deepseek.com";
/** Environment override honored for parity with the llm-deepseek adapter. */
const BASE_URL_ENV = "DEEPSEEK_BASE_URL";
const CREDENTIAL_REF = credentialRef("DEEPSEEK_API_KEY");
const BALANCE_PATH = "/user/balance";
const ROUTE_PATH = "/api/deepseek-balance";
const TIMEOUT_MS = 15000;

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store"
};

function balanceUrl() {
  const base = process.env[BASE_URL_ENV] ?? PUBLIC_BASE_URL;
  return `${base.replace(/\/+$/, "")}${BALANCE_PATH}`;
}

function sendJson(res, status, body) {
  res.writeHead(status, JSON_HEADERS);
  res.end(JSON.stringify(body));
}

function apply(ctx) {
  ctx.effect(
    () => ctx.webServer.register({
      kind: "exact",
      path: ROUTE_PATH,
      handler: async (req, res) => {
        try {
          const hit = await ctx.credentials.resolve(CREDENTIAL_REF);
          if (hit === void 0) {
            sendJson(res, 503, {
              ok: false,
              error: "no-api-key",
              message: "未配置 DEEPSEEK_API_KEY：请在 设置 → 模型 中填写 DeepSeek API Key。"
            });
            return;
          }
          const response = await fetch(balanceUrl(), {
            headers: {
              Authorization: `Bearer ${hit.value}`,
              Accept: "application/json"
            },
            signal: AbortSignal.timeout(TIMEOUT_MS)
          });
          const text = await response.text();
          res.writeHead(response.status, JSON_HEADERS);
          res.end(text);
        } catch (error) {
          ctx.logger.warn("dsh-deepseek-quota: failed to fetch DeepSeek balance");
          ctx.logger.warn(error);
          sendJson(res, 502, {
            ok: false,
            error: "fetch-failed",
            message: error instanceof Error ? error.message : String(error)
          });
        }
      }
    }),
    "dsh-deepseek-quota: balance route"
  );
}

export { name, inject, apply };
