import { readFileSync } from 'node:fs';

import type { PostStack } from '@poststack.dev/sdk';
import type {
	BulkCreateMailboxesResult,
	BulkMailboxRow,
	CreateMailboxInput,
	ForwardDestination,
	MailboxFilterRuleInput,
	MailboxVacationInput,
	UpdateMailboxInput,
} from '@poststack.dev/sdk';

import { MAILBOX_BULK_MAX_ROWS, parseMailboxCsv } from '../shared/mailbox-csv.ts';

import {
	consumeBoolFlag,
	consumeFlag,
	consumeHelpFlag,
	consumePaginationFlags,
	exitWithError,
	isJsonMode,
	printCommandHelp,
	printDetail,
	printResult,
	printTable,
} from '../output.ts';

/** Names the outside addresses that get no copies because they have not said yes. */
function waitingNote(destinations: ForwardDestination[] | undefined): string {
	const waiting = (destinations ?? []).filter((d) => d.status === 'pending');
	return waiting.length > 0
		? `\nnot said yes yet, so no copies go there: ${waiting.map((d) => d.address).join(', ')}`
		: '';
}

/**
 * `--domain-id` takes what `poststack domains list` shows (`dom_…`) or the
 * numeric id. The API accepts both for `domainId`; only a positive integer is
 * sent as a number, so `dom_…` is not rejected client-side as "not an integer".
 */
export function parseDomainId(raw: string): number | string {
	const value = raw.trim();
	if (/^[1-9]\d*$/.test(value)) return Number(value);
	if (/^dom_[A-Za-z0-9_-]+$/.test(value)) return value;
	exitWithError('--domain-id must be a dom_… public id or a numeric id');
}

const HELP = `
poststack mailboxes <list|get|create|import|invite|update|delete|filters|senders|categories|vacation|identities> [options]

  list                                List mailboxes (--page N --limit N)
  get <id>                            Get mailbox by publicId (mb_…)
  create                              Create a mailbox
    --domain-id <id>                  parent domain: dom_… public id or
                                      numeric id (required)
    --local-part <name>               local-part (e.g. "hello") (required)
    --password <password>             initial password (required)
    --display-name <name>             optional friendly name
    --quota-bytes <n>                 optional quota in bytes
  import <file.csv|->                 Create many mailboxes from a CSV (or stdin).
                                      Header line names the columns: address
                                      (required), name, quota (GB, or "500 MB"),
                                      aliases (space/;-separated), password,
                                      invite (an address to email a set-password
                                      link to). Each row: password OR invite.
                                      Rows whose mailbox exists are skipped.
    --dry-run                         check every row, create nothing
  forward-resend <id> --address <email>  Ask a forwarding address again
  invite <id> --email <address>       Email a one-time set-password link
                                      (valid 7 days) for the mailbox
  update <id>                         Update mailbox by publicId (mb_…)
    --display-name <name>             friendly name
    --quota-bytes <n>                 quota in bytes
    --status <active|suspended>       suspend or reactivate
    --forward-to <csv>                auto-forward every message to 1-10
                                      comma-separated addresses; pass ""
                                      to turn forwarding off
    --forward-mode <relay|wrapped>    relay (default) forwards the message
                                      unchanged; wrapped adds a Fwd:
                                      subject and a quoted header block
    --forward-keep-copy <true|false>  also deliver to this mailbox while
                                      forwarding (default true)
    --signature-html <html|@file>     signature appended to HTML mail; @file
                                      reads it from a file; "" clears it
    --signature-text <text|@file>     plain-text signature (omit the "-- "
                                      delimiter, it is added); "" clears it
  delete <id>                         Delete mailbox by publicId (mb_…)
  filters <id>                        List the mailbox's mail filters, in run order
    --set <file.json|->               REPLACE every filter with the rules in
                                      the file (or stdin): a JSON array, or
                                      { "rules": [...] }. [] removes them all.
                                      Each rule: name, conditions [{ field,
                                      operator, value, header }], actions
                                      [{ type, folder|label|to|category|flag }],
                                      matchAll, stopProcessing, enabled — or
                                      the older field/operator/value/action/
                                      actionArg form. See the API docs.
  senders <id>                        List blocked, allowed and categorised senders
    --block <address|domain>          send their mail to Junk
    --discard                         with --block: drop it instead (no bounce)
    --allow <address|domain>          never send their mail to Junk
    --category <address|domain>=<primary|updates|promotions|social|forums>
                                      always file their mail in that category
    --remove <msr_…>                  remove an entry
  categories <id> <on|off>            Turn inbox categories on or off
  vacation <id>                       Show the automatic reply (out of office)
    --set <file.json|->               REPLACE it with the settings in the file:
                                      { enabled, startsAt, endsAt, subject,
                                      bodyText, bodyHtml, audience (everyone|
                                      organisation), externalEnabled,
                                      externalBodyText, intervalDays }
    --off                             switch it off, keeping the message
  identities <id>                     The From addresses the mailbox may send
                                      as: its own, aliases, groups
`;

/** `@path` reads the value from a file; "" clears. */
function signatureArg(value: string): string | null {
	const text = value.startsWith('@') ? readFileSync(value.slice(1), 'utf-8') : value;
	return text.trim() === '' ? null : text;
}

function readFilterRules(source: string): MailboxFilterRuleInput[] {
	let parsed: unknown;
	try {
		parsed = JSON.parse(readFileSync(source === '-' ? 0 : source, 'utf-8'));
	} catch (error: unknown) {
		exitWithError(
			`Could not read filter rules from ${source === '-' ? 'stdin' : source}: ${
				error instanceof Error ? error.message : String(error)
			}`,
		);
	}
	const rules =
		parsed && typeof parsed === 'object' && 'rules' in parsed
			? (parsed as { rules: unknown }).rules
			: parsed;
	if (!Array.isArray(rules)) {
		exitWithError('Filter rules must be a JSON array, or an object with a "rules" array');
	}
	return rules as MailboxFilterRuleInput[];
}

function requireId(arg: string | undefined): string {
	if (!arg) exitWithError('Mailbox publicId is required (e.g. mb_…)');
	return arg;
}

export async function runMailboxesCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'list': {
			const { page, per_page } = consumePaginationFlags(args);
			const result = await client.mailboxes.list({ page, per_page });
			printTable(
				result.data,
				['id', 'emailAddress', 'displayName', 'status', 'createdAt'],
				result,
			);
			return;
		}
		case 'get': {
			const result = await client.mailboxes.get(requireId(args[0]));
			printDetail(result);
			return;
		}
		case 'create': {
			const domainIdStr = consumeFlag(args, '--domain-id');
			const localPart = consumeFlag(args, '--local-part');
			const password = consumeFlag(args, '--password');
			const displayName = consumeFlag(args, '--display-name');
			const quotaStr = consumeFlag(args, '--quota-bytes');
			if (!domainIdStr) exitWithError('--domain-id is required');
			if (!localPart) exitWithError('--local-part is required');
			if (!password) exitWithError('--password is required');
			const domainId = parseDomainId(domainIdStr);
			const quotaBytes = quotaStr ? Number(quotaStr) : undefined;
			if (quotaStr && !Number.isFinite(quotaBytes)) {
				exitWithError('--quota-bytes must be a number');
			}
			const result = await client.mailboxes.create({
				// The API takes `dom_…` or a number; the cast is a no-op once the
				// SDK's CreateMailboxInput.domainId is `number | string`.
				domainId: domainId as CreateMailboxInput['domainId'],
				localPart,
				password,
				...(displayName ? { displayName } : {}),
				...(quotaBytes !== undefined ? { quotaBytes } : {}),
			});
			printResult(result, () => `created: ${result.emailAddress}`);
			return;
		}
		case 'import': {
			const dryRun = consumeBoolFlag(args, '--dry-run');
			const source = args[0];
			if (!source) exitWithError('Give the CSV file to import, or - for stdin');
			let text: string;
			try {
				text = readFileSync(source === '-' ? 0 : source, 'utf-8');
			} catch (error: unknown) {
				exitWithError(
					`Could not read ${source === '-' ? 'stdin' : source}: ${
						error instanceof Error ? error.message : String(error)
					}`,
				);
			}
			const parsed = parseMailboxCsv(text);
			if (parsed.errors.length > 0) exitWithError(parsed.errors.join(' '));
			const rows: BulkMailboxRow[] = parsed.rows.map((row) => ({
				line: row.line,
				address: row.address,
				aliases: row.aliases,
				...(row.displayName !== undefined ? { displayName: row.displayName } : {}),
				...(row.quotaBytes !== undefined ? { quotaBytes: row.quotaBytes } : {}),
				...(row.quotaRaw !== undefined ? { quota: row.quotaRaw } : {}),
				...(row.password !== undefined ? { password: row.password } : {}),
				...(row.inviteEmail !== undefined ? { inviteEmail: row.inviteEmail } : {}),
			}));
			// The API takes MAILBOX_BULK_MAX_ROWS a request; a big file goes in
			// several, and the results are merged as if it were one.
			const merged: BulkCreateMailboxesResult = {
				dryRun,
				summary: { total: 0, created: 0, ready: 0, exists: 0, failed: 0, invitesSent: 0 },
				rows: [],
			};
			for (let i = 0; i < rows.length; i += MAILBOX_BULK_MAX_ROWS) {
				const batch = await client.mailboxes.bulkCreate({
					rows: rows.slice(i, i + MAILBOX_BULK_MAX_ROWS),
					dryRun,
				});
				for (const key of Object.keys(merged.summary) as Array<keyof typeof merged.summary>)
					merged.summary[key] += batch.summary[key];
				merged.rows.push(...batch.rows.map((r) => ({ ...r, index: r.index + i })));
			}
			const { summary } = merged;
			printTable(
				merged.rows.map((r) => ({
					line: r.line,
					address: r.address,
					status: r.status,
					detail:
						r.error ??
						[
							r.aliases.length ? `aliases: ${r.aliases.join(' ')}` : '',
							r.invite ? `invite: ${r.invite}` : '',
						]
							.filter(Boolean)
							.join(', '),
				})),
				['line', 'address', 'status', 'detail'],
				merged,
			);
			if (!isJsonMode())
				printResult(merged, () =>
					dryRun
						? `dry run: ${summary.ready} ready, ${summary.exists} already exist, ${summary.failed} with errors — nothing was created`
						: `${summary.created} created, ${summary.exists} already existed, ${summary.failed} failed, ${summary.invitesSent} invite(s) sent`,
				);
			if (summary.failed > 0) process.exitCode = 1;
			return;
		}
		case 'invite': {
			const email = consumeFlag(args, '--email');
			const id = requireId(args[0]);
			if (!email) exitWithError('--email is required: the address the link is sent to');
			const result = await client.mailboxes.sendInvite(id, email);
			printResult(result, () => `invite sent to ${email} (valid until ${result.expiresAt})`);
			return;
		}
		case 'forward-resend': {
			const address = consumeFlag(args, '--address');
			const id = requireId(args[0]);
			if (!address)
				exitWithError('--address is required: the forwarding address to ask again');
			const result = await client.mailboxes.resendForwardInvite(id, address);
			printResult(
				result,
				() => `asked ${result.address} again; it gets copies once it says yes`,
			);
			return;
		}
		case 'update': {
			const id = requireId(args[0]);
			const displayName = consumeFlag(args, '--display-name');
			const quotaStr = consumeFlag(args, '--quota-bytes');
			const status = consumeFlag(args, '--status');
			const forwardTo = consumeFlag(args, '--forward-to');
			const forwardMode = consumeFlag(args, '--forward-mode');
			const keepCopyFlag = consumeFlag(args, '--forward-keep-copy');
			const signatureHtml = consumeFlag(args, '--signature-html');
			const signatureText = consumeFlag(args, '--signature-text');
			const input: UpdateMailboxInput = {};
			// Presence, not truthiness: "" is how a signature is cleared.
			if (signatureHtml !== undefined) input.signatureHtml = signatureArg(signatureHtml);
			if (signatureText !== undefined) input.signatureText = signatureArg(signatureText);
			if (displayName !== undefined) input.displayName = displayName;
			if (quotaStr !== undefined) {
				const quotaBytes = Number(quotaStr);
				if (!Number.isInteger(quotaBytes)) exitWithError('--quota-bytes must be a number');
				input.quotaBytes = quotaBytes;
			}
			if (status !== undefined) {
				if (status !== 'active' && status !== 'suspended') {
					exitWithError('--status must be active or suspended');
				}
				input.status = status;
			}
			// Presence, not truthiness: `--forward-to ""` is the only way to
			// turn forwarding off, and a falsiness check would drop it.
			if (forwardTo !== undefined) input.forwardTo = forwardTo;
			if (forwardMode !== undefined) {
				if (forwardMode !== 'relay' && forwardMode !== 'wrapped') {
					exitWithError('--forward-mode must be relay or wrapped');
				}
				input.forwardMode = forwardMode;
			}
			if (keepCopyFlag !== undefined) {
				if (keepCopyFlag !== 'true' && keepCopyFlag !== 'false') {
					exitWithError('--forward-keep-copy must be true or false');
				}
				input.forwardKeepCopy = keepCopyFlag === 'true';
			}
			if (Object.keys(input).length === 0) {
				exitWithError(
					'Provide at least one of --display-name, --quota-bytes, --status, --forward-to, --forward-mode, --forward-keep-copy, --signature-html, --signature-text',
				);
			}
			const mailbox = await client.mailboxes.update(id, input);
			printResult(
				mailbox,
				() =>
					`updated: ${mailbox.emailAddress}${
						mailbox.forwardTo
							? `\nforwarding to ${mailbox.forwardTo} (${mailbox.forwardMode}, keep copy: ${mailbox.forwardKeepCopy})${waitingNote(mailbox.forwardDestinations)}`
							: '\nforwarding off'
					}`,
			);
			return;
		}
		case 'delete': {
			const id = requireId(args[0]);
			const result = await client.mailboxes.delete(id);
			printResult(result, () => `deleted: ${id}`);
			return;
		}
		case 'vacation': {
			const setFrom = consumeFlag(args, '--set');
			const off = args.includes('--off');
			const id = requireId(args.filter((a) => a !== '--off')[0]);
			let vacation;
			if (setFrom !== undefined) {
				vacation = await client.mailboxes.setVacation(
					id,
					JSON.parse(
						readFileSync(setFrom === '-' ? 0 : setFrom, 'utf-8'),
					) as MailboxVacationInput,
				);
			} else if (off) {
				const current = await client.mailboxes.getVacation(id);
				const { active: _active, updatedAt: _updatedAt, ...rest } = current;
				vacation = await client.mailboxes.setVacation(id, { ...rest, enabled: false });
			} else {
				vacation = await client.mailboxes.getVacation(id);
			}
			printDetail(vacation);
			return;
		}
		case 'identities': {
			const identities = await client.mailboxes.listIdentities(requireId(args[0]));
			printTable(identities, ['address', 'kind', 'displayName', 'sendVia'], { identities });
			return;
		}
		case 'filters': {
			const setFrom = consumeFlag(args, '--set');
			const id = requireId(args[0]);
			const rules =
				setFrom === undefined
					? await client.mailboxes.listFilters(id)
					: await client.mailboxes.setFilters(id, readFilterRules(setFrom));
			printTable(
				rules.map((r) => ({
					...r,
					position: r.position + 1,
					actionArg: r.actionArg ?? '',
				})),
				[
					'position',
					'name',
					'field',
					'operator',
					'value',
					'action',
					'actionArg',
					'enabled',
				],
				{ rules },
			);
			return;
		}
		case 'senders': {
			const block = consumeFlag(args, '--block');
			const allow = consumeFlag(args, '--allow');
			const category = consumeFlag(args, '--category');
			const remove = consumeFlag(args, '--remove');
			const discard = args.includes('--discard');
			const rest = args.filter((a) => a !== '--discard');
			const id = requireId(rest[0]);
			if (remove) await client.mailboxes.removeSenderRule(id, remove);
			if (block) {
				await client.mailboxes.addSenderRule(id, {
					pattern: block,
					kind: 'block',
					blockAction: discard ? 'discard' : 'junk',
				});
			}
			if (allow) await client.mailboxes.addSenderRule(id, { pattern: allow, kind: 'allow' });
			if (category) {
				const [pattern, value] = category.split('=');
				const categories = [
					'primary',
					'updates',
					'promotions',
					'social',
					'forums',
				] as const;
				const chosen = categories.find((c) => c === value);
				if (!pattern || !chosen) {
					exitWithError(
						'--category takes <address|domain>=<primary|updates|promotions|social|forums>',
					);
				}
				await client.mailboxes.addSenderRule(id, {
					pattern,
					kind: 'category',
					category: chosen,
				});
			}
			const result = await client.mailboxes.listSenderRules(id);
			printTable(
				result.senderRules.map((r) => ({
					...r,
					detail: r.kind === 'block' ? (r.blockAction ?? 'junk') : (r.category ?? ''),
				})),
				['id', 'kind', 'pattern', 'detail'],
				result,
			);
			return;
		}
		case 'categories': {
			const id = requireId(args[0]);
			const state = args[1];
			if (state !== 'on' && state !== 'off') exitWithError('Say `on` or `off`.');
			const result = await client.mailboxes.setCategories(id, state === 'on');
			printResult(
				result,
				() => `inbox categories ${result.categoriesEnabled ? 'on' : 'off'}`,
			);
			return;
		}
		default:
			exitWithError(
				`Unknown mailboxes subcommand: ${sub}. Run \`poststack mailboxes --help\`.`,
			);
	}
}
