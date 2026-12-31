# @poststack.dev/cli

Command-line interface for the
[PostStack Email API](https://poststack.dev) — a GDPR-compliant, EU-hosted
[email API](https://poststack.dev). Send transactional email, manage sending domains,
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
# Show the CLI version
poststack --version

# Send a transactional email
poststack emails send \
  --to ada@example.com \
  --subject "Hello" \
  --html "<p>Hi from PostStack!</p>" \
  --from no-reply@yourdomain.com

# List sending domains
poststack domains list

# Verify a domain after configuring DNS
poststack domains verify 12

# Serve webmail at the domain's own address (then publish the "webmail" CNAME it adds)
poststack domains update 12 --webmail-host mail.example.com

# Create a contact
poststack contacts create --email ada@example.com --name "Ada Lovelace"

# Create a mailbox (--domain-id takes the dom_… id `domains list` shows, or the numeric id)
poststack mailboxes create --domain-id dom_abc123 --local-part hello --password 'a-long-password'

# Create a whole team's mailboxes from a CSV (address,name,quota,aliases,password,invite);
# check it first, then run it for real. Rows that already exist are skipped.
poststack mailboxes import people.csv --dry-run
poststack mailboxes import people.csv

# Draft, then send, a reply to an inbound email
poststack inbound draft-reply 42 --tone formal
poststack inbound reply 42 --from support@yourdomain.com --text "Thanks!" --cc team@yourdomain.com

# Paginate any list command
poststack emails list --page 2 --limit 100

# Per-command help
poststack broadcasts --help
```

## JSON output

Pass `--json` anywhere on the command line and every command emits
machine-readable JSON instead of a human-readable table:

```bash
poststack contacts list --json | jq '.data[].email'
poststack domains list --json | jq '.domains[].name'

# Errors also emit JSON (to stderr) so scripts can branch on them:
poststack emails get bad-id --json
# {"error":"Email not found","statusCode":404,"code":"not_found"}
```

## Exit codes

| Code | Meaning                                          |
| ---- | ------------------------------------------------ |
| 0    | success                                          |
| 1    | user input or configuration error                |
| 2    | API error (`PostStackError` returned by the SDK) |

Run `poststack help` for the full command list, or
`poststack <command> --help` for per-command details.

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
- [Pricing](https://poststack.dev/pricing)
- [TypeScript SDK](https://poststack.dev/docs/sdk) · [MCP server](https://poststack.dev/docs/mcp)
- [Status](https://poststack.dev/status) · [Support](https://poststack.dev/support)
