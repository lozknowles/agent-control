# Subscription chat desk on Sentinel

The browser sends the displayed prompt to each selected, enabled client once after confirmation. Grok uses Grok Build ACP with cached login. Gemini uses Antigravity CLI structured stdin with Google One AI credit overages turned off for the invocation. These clients can differ from the consumer web chat products. No tabs, cookies, browser passwords or third-party API keys are needed. The desk has no paid API fallback. Model availability, account billing and installed client versions need real host checks. A timeout can still consume quota. The service does not share state with Configuration 14 or register as a production Agent Control provider.

## Deploy privately

Use a separate unprivileged Sentinel account with its own home, no private repositories, credentials for unrelated services, plugins, MCP servers, hooks or shared client state. Use trusted Node 22+ and official clients. Keep files outside the benchmark checkout. The account's user service manager must be running. Check port 8741 is free and do not overwrite an existing installation or configuration.

1. Place this directory at ~/subscription-chat. Run the following as the dedicated account in that directory on a fresh install.

```sh
node --test *.test.mjs
install -d -m 700 ~/.config/subscription-chat ~/.config/systemd/user
(umask 077; set -C; printf '{}\n' > ~/.config/subscription-chat/routes.json)
install -m 600 subscription-chat.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now subscription-chat.service
systemctl --user is-active subscription-chat.service
curl -fsS http://127.0.0.1:8741/ | grep '^const enabled='
```

2. Empty configuration starts the private UI with zero connected providers. Use existing SSH local forwarding (127.0.0.1:8741 to 127.0.0.1:8741 on Sentinel). Open the private URL in ~/.config/subscription-chat/session through the tunnel. Keep the fragment private. A restart changes it. Never expose the listener through a public proxy. Confirm start after logout separately. Stop with systemctl --user disable --now subscription-chat.service.

3. Use grok login --device-auth and agy login --no-browser for personal accounts if required. The owner should complete sign-in directly. Verify grok models and agy models and the clients’ supported flags. Check the first-party model is included and automatic top-ups, paid usage, existing paid credit draw and overages are disabled or unavailable. Do not change billing settings, purchase anything or enable a provider when uncertain. Check agy login --status and agy usage --json. Use isolated default profiles without API keys. A custom ~/.grok/config.toml blocks the route. The service does not read token files. Machine policies must not redirect requests or permit paid usage.

4. Add only verified providers to routes.json using real first-party IDs. The two flags are operator attestations, not automated billing checks. The example is deliberately disabled and must be edited before use. Omit unavailable providers entirely.

```json
{
  "Grok":{"model":"grok-REPLACE","personalLoginVerified":false,"paidUsageDisabled":false},
  "Gemini":{"model":"gemini-REPLACE","personalLoginVerified":false,"paidUsageDisabled":false}
}
```

5. Restart the user service and open the refreshed session. Verify one harmless short reply per enabled route and compare allowance and billing before and after. If status is uncertain revert that route. Do not send benchmark material. Restrict prompts to non-sensitive text. Review the prompt before any critique or review round. Responses may include identifying information. A failed provider can be retried separately by clicking Send again. Exported JSON includes all answers and prompts in plaintext. Provider clients may retain their own history.

## Other modes and checks

Opening the HTML file alone is manual. The separate foreground command node sentinel.mjs --allow-chatgpt retains the previous Codex-only pilot on the same port. Do not run both at once. The Node tests use simulated browser controls and fake local clients with a real loopback listener. They do not prove live entitlements or client compatibility.
