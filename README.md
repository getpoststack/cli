# @poststack.dev/cli

Command-line interface for the
[PostStack Email API](https://poststack.dev) — a GDPR-compliant, EU-hosted
[email API](https://poststack.dev) up to 75% cheaper than Resend,
SendGrid, and Postmark. Send transactional email, manage sending domains,
rotate API keys, and inspect contacts from your shell or CI pipeline.

## Install

```bash
npm install -g @poststack.dev/cli
# or use it without installing
npx @poststack.dev/cli help
```

## Configure

```bash
poststack configure
# Or non-interactively:
poststack configure --api-key sk_live_...
```

This writes `~/.poststack/config.json` with mode 0600. You can also set
`POSTSTACK_API_KEY` to override the file.

## Examples

```bash
# Send a transactional email
poststack send \
  --to ada@example.com \
  --subject "Hello" \
  --html "<p>Hi from PostStack!</p>" \
  --from no-reply@yourdomain.com

# List sending domains
poststack domains list

# Verify a domain after configuring DNS
poststack domains verify 12

# Create a contact
poststack contacts create --email ada@example.com --name "Ada Lovelace"

# Get JSON output for scripting
poststack contacts list --json | jq '.data[].email'
```

Run `poststack help` for the full command list.

## Distribution

Built with `bun build` to a single ESM file in `dist/cli.js` so it runs under
Node 20+ and Bun without bundler shenanigans.

```bash
bun run build
npm publish
```

## Links

- [PostStack — EU-hosted email API](https://poststack.dev)
- [CLI documentation](https://poststack.dev/docs/cli)
- [REST API reference](https://poststack.dev/docs)
- [Pricing](https://poststack.dev/pricing) · [Compare](https://poststack.dev/pricing/compare)
- [TypeScript SDK](https://poststack.dev/docs/sdk) · [MCP server](https://poststack.dev/docs/mcp)
- [Status](https://poststack.dev/status) · [Support](https://poststack.dev/support)
