import { readFileSync } from 'node:fs';

import type { PostStack } from '@poststack.dev/sdk';
import type {
	CreateMailboxInput,
	MailboxFilterRuleInput,
	UpdateMailboxInput,
} from '@poststack.dev/sdk';

import {
	consumeFlag,
	consumeHelpFlag,
	consumePaginationFlags,
	exitWithError,
	printCommandHelp,
	printDetail,
	printResult,
	printTable,
} from '../output.ts';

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
poststack mailboxes <list|get|create|update|delete|filters> [options]

  list                                List mailboxes (--page N --limit N)
  get <id>                            Get mailbox by publicId (mb_…)
  create                              Create a mailbox
    --domain-id <id>                  parent domain: dom_… public id or
                                      numeric id (required)
    --local-part <name>               local-part (e.g. "hello") (required)
    --password <password>             initial password (required)
    --display-name <name>             optional friendly name
    --quota-bytes <n>                 optional quota in bytes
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
                                      Each rule: name, field (from|to|cc|
                                      subject|any_recipient), operator
                                      (contains|not_contains|is|is_not),
                                      value, action (fileinto|addflag|discard|
                                      stop), actionArg, enabled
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
							? `\nforwarding to ${mailbox.forwardTo} (${mailbox.forwardMode}, keep copy: ${mailbox.forwardKeepCopy})`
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
		default:
			exitWithError(
				`Unknown mailboxes subcommand: ${sub}. Run \`poststack mailboxes --help\`.`,
			);
	}
}
