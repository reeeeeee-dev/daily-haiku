// OAuth flow for Claude Code tokens.
//
// Refresh tokens are SINGLE-USE: every call to /oauth/token returns a fresh
// access_token AND a fresh refresh_token. We persist the new refresh_token in
// KV immediately so the next cron run can use it. Access tokens live 8 hours;
// we don't bother caching them since the worker only runs once per day.

const OAUTH_TOKEN_URL = "https://console.anthropic.com/v1/oauth/token";
const OAUTH_CLIENT_ID = "9d1c250a-e61b-44d9-88ed-5944d1962f5e";
const OAUTH_SCOPE =
  "user:profile user:inference user:sessions:claude_code user:mcp_servers";

const KV_REFRESH_TOKEN_KEY = "refresh_token";

interface OAuthTokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

export interface AccessTokenResult {
  accessToken: string;
  expiresAt: number;
}

/**
 * Reads the current refresh token from KV (falling back to the secret on
 * first run), refreshes it against the OAuth endpoint, persists the new
 * rotated refresh token back to KV, and returns the access token.
 */
export async function getAccessToken(
  kv: KVNamespace,
  initialRefreshToken: string,
): Promise<AccessTokenResult> {
  const storedRefreshToken = await kv.get(KV_REFRESH_TOKEN_KEY);
  const refreshToken = storedRefreshToken ?? initialRefreshToken;

  if (!refreshToken) {
    throw new Error(
      "No refresh token available. Set CLAUDE_REFRESH_TOKEN secret or seed OAUTH_KV.",
    );
  }

  const response = await fetch(OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: OAUTH_CLIENT_ID,
      scope: OAUTH_SCOPE,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(
      `OAuth refresh failed: ${response.status} ${response.statusText} - ${body}`,
    );
  }

  const data = (await response.json()) as OAuthTokenResponse;

  // CRITICAL: persist the rotated refresh token before returning, otherwise
  // the next run will try the now-invalid one and get invalid_grant.
  await kv.put(KV_REFRESH_TOKEN_KEY, data.refresh_token);

  return {
    accessToken: data.access_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  };
}
