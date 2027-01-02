# @poststack.dev/cli

## 0.9.0

### Added

- `broadcasts create|update --repeat weekly|every_two_weeks|monthly --repeat-timezone <zone>` and `broadcasts stop-repeat <id>`.
- `broadcasts sales <id>`.
- `poststack templates update --if-version <N>`.
- `poststack mail-archive hold-get|hold-add`, `hold --scope messages --messages <ids>` and `search --hold`.
- `poststack mailboxes forward-resend <id> --address <email>`: ask a forwarding address again.

## 0.8.0

### Changed

- `broadcasts non-openers|non-clickers` print the contact's `con_…` id (the API now returns the public id).

### Added

- `poststack broadcasts update`, `contact-properties update|option-usage`, `templates render|version|presets|use-preset` and `contacts get-by-email`.
- `poststack brands list|get|current|create|rename|delete`.
- `poststack suppressions stats|import --file <path>|export`.
- `poststack subscription-topics get|update|delete|subscribers|subscribe|unsubscribe|contact` (`get` now takes the `top_…` id and shows subscriber counts).
- `poststack segments members|growth|broadcasts|add-contacts|remove-contact`.
- `poststack broadcasts variant-stats|non-openers|non-clickers|resend`; `poststack signup-forms delete`; `poststack workflows rename|validate|graph|rotate-secret`.
- `poststack audience update --unsubscribe-scope all|marketing` (team-wide).
- `poststack allowance [--brand <brd_…>]` — daily and monthly limits, used, remaining, complaint rate and holds; `brand-kit update --compliance-footer auto|off|inherit`.
- `poststack broadcasts end-ab-test <id>` and `broadcasts pick-winner <id> --variant-id <n>`; `broadcasts create --track-opens on|off --track-clicks on|off --utm-source/--utm-medium/--utm-campaign`.
- `poststack brand-kit get|update|reset` and `poststack assets list|get|upload|delete` — the brand kit and the image library.
- `poststack templates versions <id>`, `poststack templates restore <id> <version>`, and `templates update <id> --draft` (save a draft only; a published template's edit otherwise goes live, as before) / `--publish`.
- `segments create --rules '<json>'` and `segments update <id> [--name] [--rules <json>|none]` — dynamic segments, nested groups included.

### Changed

- `broadcasts pause` is gone. It was an alias for `cancel`, which stops a
  broadcast permanently; it now exits with an error saying so.

### Added

- `broadcasts test <id> --email <addr> --contact <con_id>` — merge the test
  copy as a chosen contact.
- `teams` (list, create, clients, billing, set-contact, pay-link, pay-links,
  revoke-pay-link, set-price, pending, invite, move-domain) — agency client
  teams, pay links and fixed client prices; global `--team <id>` acts on a
  client team your team manages.
- `domains update <id> --webmail-host <host>` (or `--clear-webmail-host`) —
  serve webmail at the domain's own address, e.g. `mail.example.com`.
- `mail-migrations google-test`, `google-users`, `labels`, `folders` and
  `dns-cleanup`; `create --google-workspace --labels <keywords|folders>`.
- `mailboxes import <file.csv> [--dry-run]` — create many mailboxes from a
  CSV (address, name, quota, aliases, password or invite); rows that already
  exist are skipped, so a fixed file can be re-run. `mailboxes invite <id>
--email <address>` emails a one-time set-password link.
- `mail-archive` — retention policies and legal holds for hosted mailboxes:
  `status`, `policy --years <n|forever> [--domain] [--lock]`, `unpolicy`,
  `hold`, `release`, `sweep`, `search`, `download <id> --out`, and
  `export --out file.mbox` (streamed to disk).
- `mailboxes senders <id>` — list, `--block` (with `--discard`), `--allow`,
  `--category addr=promotions`, `--remove msr_…`; `mailboxes categories <id>
on|off`. `mailboxes filters --set` accepts multi-condition rules.
- `mail-migrations add --sign-in` (Gmail): add mailboxes without app
  passwords; each signs in with Google from `sign-in-link`.
- `mail-migrations` — move a domain's mailboxes here from another provider.
  Passwords are read from a file or stdin (`add --file accounts.csv`,
  `password --file -`), never from flags. Microsoft 365 mailboxes sign in
  with Microsoft instead: `sign-in-link <mig_…> <mma_…>` prints the link for
  the mailbox's owner.

## 0.7.0

### Added

- `inbound forward` gains `--cc` and `--bcc` (comma-separated); the API now
  accepts copy recipients on a forward.

## 0.6.0

### Added

- `inbound draft-reply <id> [--tone formal|friendly|casual]` prints a reply
  skeleton (suggested from and subject, salutation, quoted original, threading
  headers) without sending anything.
- `inbound reply` gains `--cc` and `--bcc` (comma-separated). `inbound forward`
  has no copy flags because `POST /inbound/{id}/forward` does not accept them.
- `mailboxes filters <id>` lists a mailbox's mail filters; `--set <file.json|->`
  replaces them from a JSON array (or `{ "rules": [...] }`).
- `mailboxes update` gains `--signature-html` and `--signature-text` (`@file`
  reads the value from a file, `""` clears it).

### Fixed

- `mailboxes create --domain-id` rejected the `dom_…` id that `domains list`
  prints ("must be an integer"). It now accepts `dom_…` or a numeric id; the API
  already took both.

## 0.5.0

### Added

- `webhooks rotate-secret <id> --grace-hours <n>`. The old signing secret keeps
  verifying for n hours (default 24, max 168) and deliveries are signed with
  both secrets during the window, so the endpoint can be redeployed without
  dropping events. `--grace-hours 0` cuts over immediately — the right call
  when the old secret has leaked. The human-readable output now states when
  the old secret stops working.
- `mailboxes update <id>` — the subcommand did not exist, so display name,
  quota, status and (since it shipped) auto-forwarding were all unreachable
  from the CLI. Flags: `--display-name`, `--quota-bytes`, `--status`,
  `--forward-to` (1-10 comma-separated addresses, `""` to turn forwarding
  off), `--forward-mode <relay|wrapped>`, `--forward-keep-copy <true|false>`.

### Fixed

- The top-level `--help` command list omitted `webhooks update`,
  `webhooks rotate-secret` and (now) `mailboxes update`.

## 0.4.0

### Added

- `workflows pause|delete|trigger` — `workflows activate` was previously a
  one-way switch from the CLI; you can now pause, delete, and manually trigger
  (`--contact <publicId>`) too.
- `templates publish|unpublish|duplicate` — templates must be published before
  they can be used in broadcasts; this was unreachable from the CLI.
- `contacts export` — streams all contacts as CSV to stdout (e.g.
  `poststack contacts export > contacts.csv`).

### Notes

- `contacts import` (CSV → contacts) is still pending; the SDK exposes
  `contacts.import`, but a robust CSV parser/column-mapping is tracked as a
  follow-up rather than shipping a fragile one.
