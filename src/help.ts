import { VERSION } from './version.ts';

export function printHelp(): void {
	process.stdout
		.write(`poststack — command-line interface for the PostStack Email API (v${VERSION})

USAGE
  poststack <command> [subcommand] [options]
  poststack <command> --help                   Per-command help
  poststack help                               This screen
  poststack --version                          Print CLI version

COMMANDS
  configure              Set or update API key + base URL
  emails                 send | list | get | cancel
  domains                list | get | create | verify | delete
  contacts               list | get | create | update | delete | suppress
  contact-properties     list | create | delete
  templates              list | get | create | update | delete
  broadcasts             list | get | create | send | cancel | test
  webhooks               list | get | create | update | delete | test | rotate-secret
  suppressions           list | add | remove
  api-keys               list | get | create | rotate | delete
  mailboxes              list | get | create | update | delete | filters
  inbound                list | get | attachments | download | draft-reply | reply | forward
  segments               list | get | create | delete
  subscription-topics    list | get | create
  signup-forms           list | get | create
  email-validations      validate
  workflows              list | get | create | activate

  send                   Alias for \`emails send\` (kept for backwards compatibility)

GLOBAL OPTIONS
  --json                 Output JSON instead of human-readable tables.
                         Applies to every command; errors also emit JSON
                         to stderr ({ "error": "...", "statusCode": N }).
  --page <n>             Page number for list commands (default 1).
  --limit <n>            Page size for list commands (default 50).
  -h, --help             Show help (top-level or per-command).
  -v, --version          Show CLI version.

EXIT CODES
  0   success
  1   user input / configuration error
  2   API error (PostStackError from the SDK)

ENVIRONMENT
  POSTSTACK_API_KEY      Overrides the configured API key.
  POSTSTACK_BASE_URL     Overrides the configured base URL.
  POSTSTACK_FROM         Default sender for \`emails send\`.

EXAMPLES
  poststack configure
  poststack emails send --to ada@example.com --subject "Hi" --html "<p>Hi!</p>" --from no-reply@me.dev
  poststack emails list --status delivered --limit 20 --json
  poststack domains list --json | jq '.domains[].name'
  poststack contacts create --email ada@example.com --name "Ada Lovelace"
  poststack api-keys rotate 12
`);
}
