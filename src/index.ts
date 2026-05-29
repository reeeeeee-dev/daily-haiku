import { getAccessToken } from "./auth";
import { callClaude, HAIKU_MODEL } from "./claude";

export interface Env {
  OAUTH_KV: KVNamespace;
  CLAUDE_REFRESH_TOKEN: string;
}

// The single prompt the worker runs each day. Keep it short — user spec is
// "minimal tokens". Edit freely.
const DAILY_PROMPT = "Write one short haiku about today. No preamble.";

/**
 * Returns the current hour (0-23) in America/Chicago, accounting for DST
 * automatically. We rely on Intl rather than a timezone library to keep the
 * worker dependency-free.
 */
function chicagoHour(now: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    hour: "numeric",
    hour12: false,
  }).formatToParts(now);
  const hourPart = parts.find((p) => p.type === "hour");
  if (!hourPart) throw new Error("Failed to extract Chicago hour");
  // Intl can return "24" for midnight in some locales; normalize to 0.
  const hour = Number.parseInt(hourPart.value, 10);
  return hour === 24 ? 0 : hour;
}

async function runDaily(env: Env): Promise<void> {
  const { accessToken } = await getAccessToken(
    env.OAUTH_KV,
    env.CLAUDE_REFRESH_TOKEN,
  );

  const result = await callClaude(accessToken, DAILY_PROMPT, {
    model: HAIKU_MODEL,
    maxTokens: 256,
  });

  console.log(
    JSON.stringify({
      event: "daily_haiku",
      model: HAIKU_MODEL,
      input_tokens: result.inputTokens,
      output_tokens: result.outputTokens,
      stop_reason: result.stopReason,
      text: result.text,
    }),
  );
}

export default {
  // Cloudflare fires this at every cron trigger time defined in wrangler.toml.
  // We schedule for both 12:00 and 13:00 UTC and gate execution on the actual
  // Chicago wall-clock hour, so exactly one run happens per day year-round.
  async scheduled(
    event: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    const now = new Date(event.scheduledTime);
    const hour = chicagoHour(now);

    if (hour !== 7) {
      console.log(
        JSON.stringify({
          event: "skip",
          reason: "not_7am_chicago",
          chicago_hour: hour,
          scheduled_time: now.toISOString(),
        }),
      );
      return;
    }

    ctx.waitUntil(
      runDaily(env).catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        console.error(
          JSON.stringify({ event: "daily_haiku_error", error: message }),
        );
        // Rethrow so Cloudflare marks the cron invocation as failed.
        throw err;
      }),
    );
  },

  // Optional HTTP entry for manual debugging via `curl <worker-url>`.
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname !== "/run") {
      return new Response(
        "daily-haiku worker. POST /run to trigger manually.",
        { status: 200 },
      );
    }
    if (req.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405 });
    }
    try {
      await runDaily(env);
      return new Response("ok\n", { status: 200 });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return new Response(`error: ${message}\n`, { status: 500 });
    }
  },
};
