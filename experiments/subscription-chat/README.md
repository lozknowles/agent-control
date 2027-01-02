# Subscription chat pilot

This experimental companion is separate from Configuration 14. It does not register an Agent Control provider, run benchmark jobs, touch the GPU, or install a service.

## Browser only

Open Agent-Control-Chat.html in a browser. Choose a mode, enter a non-sensitive task and select accounts. Copy the prompt into each signed-in chat and paste each response back. Muse and local Qwen use your own window because no endpoint has been verified. For consensus choose a final reviewer. Debate adds one critique round before review. Competition ranks the scores you supply, with equal scores retained. Review the entire prompt before sharing it with another provider. Names and sensitive content may still appear in answers. Export JSON before closing the tab. Exports are unencrypted and include the conversation.

## Sentinel pilot

Use Node 22+ on a dedicated unprivileged Linux account with no access to private repositories or server credentials. Use a trusted Codex CLI with ChatGPT login in that account's default home. Avoid shared CLI state, installed tools and external integrations. Check included usage, extra credits and automatic purchases in the account first. CLI sign-in does not establish remaining quota. If spending cannot be ruled out, stay in manual mode.

From this folder run the local checks, then optionally start the foreground listener.

```sh
node --test *.test.mjs
codex login status
node sentinel.mjs --allow-chatgpt
```

Forward port 8741 from your workstation using an existing trusted SSH connection with local forwarding 127.0.0.1:8741:127.0.0.1:8741. Open the private URL printed by the listener. Keep that URL private. Stop with Ctrl+C and close the tunnel after use. Do not expose this server through a public proxy.

Only the Codex button sends a request. It requires confirmation per round, passes text via stdin and prefixes a fixed text-only instruction. It uses an ephemeral read-only invocation and a temporary directory. This does not replace OS isolation. The launcher omits API key environment variables, checks ChatGPT sign-in, ignores user configuration and has no fallback provider. The pilot cannot verify provider-side billing or stop work already accepted upstream. A timeout is not evidence of zero usage. No browser cookies are read.

## Qualification still required

Test with real browser controls and an isolated Sentinel account, then verify a non-sensitive response and compare allowance before and after. Confirm Grok and Gemini client entitlements and the intended Muse product before adding automated routes. For native integration use the existing job authorisation, audit, routing and cancellation paths. Do not use benchmark prompts or share answers with other providers without review.

The Node tests use a simulated DOM and fake responses. They exercise all modes, CLI refusal, temporary file cleanup and live loopback HTTP controls without model calls.
