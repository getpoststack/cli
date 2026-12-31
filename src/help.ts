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
  domains                list | get | create | update | verify | delete
  contacts               list | get | create | upsert | update | delete | suppress | export | growth | import | consent | erase
  contact-properties     list | create | delete
  templates              list | get | create | update | delete
  broadcasts             list | get | create | send | unschedule | cancel | duplicate | delete | count | checklist | test | end-ab-test | pick-winner | variant-stats | non-openers | non-clickers | resend | performance | leaderboard | links | timeline | export
  webhooks               list | get | create | update | delete | test | rotate-secret
  suppressions           list | add | remove | stats | import | export
  api-keys               list | get | create | rotate | delete
  mailboxes              list | get | create | import | invite | update | delete | filters | vacation | identities
  mail-migrations        list | get | discover | create | add | password | google-test | google-users | labels | folders | dns-cleanup | start | sync | finish | cancel
  mail-archive           status | policy | unpolicy | hold | release | sweep | search | download | export
  groups                 list | get | create | update | delete | add-member | update-member | remove-member
  inbound                list | get | attachments | download | draft-reply | reply | forward
  segments               list | get | create | update | delete | members | growth | broadcasts | add-contacts | remove-contact
  subscription-topics    list | get | create | update | delete | subscribers | subscribe | unsubscribe | contact
  brands                 list | get | current | create | rename | delete
  tags                   list | get | create | rename | delete | add | remove | bulk
  brand-kit              get | update | reset (logo, colours, font, address, footer, compliance footer)
  assets                 list | get | upload | delete (image library)
  audience               settings | update | sunset-preview (page branding, sunset policy, unsubscribe scope)
  allowance              get (daily/monthly limits, used, remaining, complaint rate, holds)
  signup-forms           list | get | create | update | delete
  email-validations      validate
  workflows              list | get | create | rename | validate | graph | rotate-secret | recipes | from-recipe | activate | pause | delete | trigger | event | stats | runs
  teams                  list | create | delete | clients | billing | set-contact | pay-link | pay-links | revoke-pay-link | move-planned | set-price | pending | invite | move-domain

  send                   Alias for \`emails send\` (kept for backwards compatibility)

GLOBAL OPTIONS
  --team <id>            Act on a client team your agency team manages
                         (sends X-PostStack-Team; needs a full-access key).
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
