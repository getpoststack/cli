import { readFileSync } from 'node:fs';

import type { PostStack } from '@poststack.dev/sdk';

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

const HELP = `
poststack emails <send|list|get|cancel> [options]

  send     Send a single transactional email
  list     List emails (--page N --limit N --status X --tag X --to X)
  get        Get email by id:       poststack emails get <id>
  cancel     Cancel queued email:   poststack emails cancel <id>
  reschedule Reschedule a queued email:
             poststack emails reschedule <id> --at <iso8601>

SEND OPTIONS
  --to <email>                 recipient (required)
  --subject <text>             subject (required)
  --from <email>               sender (required; or POSTSTACK_FROM env)
  --html <body>                inline HTML body
  --html-file <path>           HTML body from a file
  --text <body>                plaintext body
  --tag <tag>                  attach a single tag
`;

export async function runEmailsCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'send':
			return send(args, client);
		case 'list':
			return list(args, client);
		case 'get':
			return get(args, client);
		case 'cancel':
			return cancel(args, client);
		case 'reschedule':
			return reschedule(args, client);
		default:
			exitWithError(`Unknown emails subcommand: ${sub}. Run \`poststack emails --help\`.`);
	}
}

async function send(args: string[], client: PostStack): Promise<void> {
	const to = consumeFlag(args, '--to');
	const subject = consumeFlag(args, '--subject');
	const from = consumeFlag(args, '--from') ?? process.env.POSTSTACK_FROM;
	const html = consumeFlag(args, '--html');
	const htmlFile = consumeFlag(args, '--html-file');
	const text = consumeFlag(args, '--text');
	const tag = consumeFlag(args, '--tag');

	if (!to) exitWithError('--to is required');
	if (!subject) exitWithError('--subject is required');
	if (!from) exitWithError('--from is required (or set POSTSTACK_FROM)');

	let bodyHtml = html;
	if (htmlFile) {
		try {
			bodyHtml = readFileSync(htmlFile, 'utf-8');
		} catch (err: unknown) {
			exitWithError(
				`Could not read --html-file: ${err instanceof Error ? err.message : String(err)}`,
			);
		}
	}
	if (!bodyHtml && !text) exitWithError('Provide --html, --html-file, or --text');

	const result = await client.emails.send({
		from,
		to: [to],
		subject,
		...(bodyHtml ? { html: bodyHtml } : {}),
		...(text ? { text } : {}),
		...(tag ? { tags: [tag] } : {}),
	});
	printResult(result, () => `sent: ${result.id}`);
}

async function list(args: string[], client: PostStack): Promise<void> {
	const { page, per_page } = consumePaginationFlags(args);
	const status = consumeFlag(args, '--status');
	const tag = consumeFlag(args, '--tag');
	const to = consumeFlag(args, '--to');
	const result = await client.emails.list({
		page,
		per_page,
		...(status ? { status: status as 'queued' } : {}),
		...(tag ? { tag } : {}),
		...(to ? { to } : {}),
	});
	printTable(result.data, ['id', 'to', 'subject', 'status', 'createdAt'], result);
}

async function get(args: string[], client: PostStack): Promise<void> {
	const id = args[0];
	if (!id) exitWithError('Usage: poststack emails get <id>');
	const email = await client.emails.get(id);
	printDetail(email);
}

async function cancel(args: string[], client: PostStack): Promise<void> {
	const id = args[0];
	if (!id) exitWithError('Usage: poststack emails cancel <id>');
	const result = await client.emails.cancel(id);
	printResult(result, () => `cancelled: ${id}`);
}

async function reschedule(args: string[], client: PostStack): Promise<void> {
	const id = args[0];
	if (!id) exitWithError('Usage: poststack emails reschedule <id> --at <iso8601>');
	const at = consumeFlag(args, '--at');
	if (!at) exitWithError('--at <iso8601> is required (e.g. 2026-07-01T09:00:00Z)');
	const result = await client.emails.reschedule(id, at);
	printResult(result, () => `rescheduled ${id} to ${at}`);
}
