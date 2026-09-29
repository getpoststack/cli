# @poststack.dev/cli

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
