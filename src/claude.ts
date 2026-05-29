// Anthropic Messages API call using a Claude Code OAuth access token.
//
// Required quirks for OAuth-authenticated requests (vs. x-api-key):
//   - Authorization: Bearer <token>
//   - anthropic-beta must include "oauth-2025-04-20"
//   - User-Agent must look like the Claude Code CLI
//   - The system prompt MUST start with the Claude Code identity string,
//     otherwise the API rejects the request.

const MESSAGES_URL = "https://api.anthropic.com/v1/messages";
const CLAUDE_CODE_SYSTEM =
  "You are Claude Code, Anthropic's official CLI for Claude.";
const ANTHROPIC_BETA =
  "oauth-2025-04-20,interleaved-thinking-2025-05-14,claude-code-20250219";
const USER_AGENT = "claude-cli/2.1.2 (external, cli)";

export const HAIKU_MODEL = "claude-haiku-4-5";

interface MessagesResponse {
  content: Array<{ type: string; text?: string }>;
  usage: {
    input_tokens: number;
    output_tokens: number;
  };
  stop_reason: string;
}

export interface ClaudeResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  stopReason: string;
}

export async function callClaude(
  accessToken: string,
  prompt: string,
  options: { model?: string; maxTokens?: number } = {},
): Promise<ClaudeResult> {
  const model = options.model ?? HAIKU_MODEL;
  const maxTokens = options.maxTokens ?? 256; // minimal tokens per user spec

  const response = await fetch(MESSAGES_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "anthropic-version": "2023-06-01",
      "anthropic-beta": ANTHROPIC_BETA,
      "User-Agent": USER_AGENT,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      system: CLAUDE_CODE_SYSTEM,
      messages: [{ role: "user", content: prompt }],
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(
      `Claude API failed: ${response.status} ${response.statusText} - ${body}`,
    );
  }

  const data = (await response.json()) as MessagesResponse;
  const text = data.content
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text as string)
    .join("");

  return {
    text,
    inputTokens: data.usage.input_tokens,
    outputTokens: data.usage.output_tokens,
    stopReason: data.stop_reason,
  };
}
