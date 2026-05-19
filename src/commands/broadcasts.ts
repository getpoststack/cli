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
poststack broadcasts <list|get|create|send|cancel|test> [options]

  list                          List broadcasts (--page N --limit N)
  get <id>                      Get broadcast by id
  create                        Create a broadcast
    --segment-id <id>           recipients (required)
    --from <email>              (required)
    --subject <subject>         (required)
    --html <body>               inline HTML
    --html-file <path>          HTML from a file
    --text <body>               plaintext alternative
    --name <name>               internal label
    --scheduled-at <iso8601>    schedule for later
  send <id>                     Trigger a broadcast immediately
  cancel <id>                   Cancel a queued or sending broadcast (alias: pause)
  test <id> --email <email>     Send a test version to one address

NOTE
  The PostStack API exposes cancel but not pause/resume/delete. \`pause\`
  is an alias for \`cancel\`; \`resume\` and \`delete\` are not available.
`;

function requireId(arg: string | undefined): string {
	if (!arg) exitWithError('Broadcast id is required');
	return arg;
}

function readHtml(args: string[]): string | undefined {
	const inline = consumeFlag(args, '--html');
	const file = consumeFlag(args, '--html-file');
	if (file) {
		try {
			return readFileSync(file, 'utf-8');
		} catch (err: unknown) {
			exitWithError(
				`Could not read --html-file: ${err instanceof Error ? err.message : String(err)}`,
			);
		}
	}
	return inline;
}

export async function runBroadcastsCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'list': {
			const { page, per_page } = consumePaginationFlags(args);
			const result = await client.broadcasts.list({ page, per_page });
			printTable(
				result.data,
				['id', 'publicId', 'subject', 'status', 'totalRecipients', 'createdAt'],
				result,
			);
			return;
		}
		case 'get': {
			const result = await client.broadcasts.get(requireId(args[0]));
			printDetail(result);
			return;
		}
		case 'create': {
			const segmentId = consumeFlag(args, '--segment-id');
			const from = consumeFlag(args, '--from');
			const subject = consumeFlag(args, '--subject');
			const html = readHtml(args);
			const text = consumeFlag(args, '--text');
			const name = consumeFlag(args, '--name');
			const scheduledAt = consumeFlag(args, '--scheduled-at');
			if (!segmentId) exitWithError('--segment-id is required');
			if (!from) exitWithError('--from is required');
			if (!subject) exitWithError('--subject is required');
			if (!html && !text) exitWithError('Provide --html, --html-file, or --text');
			const result = await client.broadcasts.create({
				segment_id: segmentId,
				from,
				subject,
				...(html ? { html } : {}),
				...(text ? { text } : {}),
				...(name ? { name } : {}),
				...(scheduledAt ? { scheduled_at: scheduledAt } : {}),
			});
			printResult(result, () => `created: ${result.publicId}`);
			return;
		}
		case 'send': {
			const id = requireId(args[0]);
			const result = await client.broadcasts.send(id);
			printResult(result, () => `sending: ${id}`);
			return;
		}
		case 'pause':
		case 'cancel': {
			const id = requireId(args[0]);
			const result = await client.broadcasts.cancel(id);
			printResult(result, () => `cancelled: ${id}`);
			return;
		}
		case 'resume':
		case 'delete':
			exitWithError(
				`broadcasts ${sub} is not supported by the PostStack API. See \`poststack broadcasts --help\`.`,
			);
			return;
		case 'test': {
			const id = requireId(args[0]);
			args.shift();
			const email = consumeFlag(args, '--email');
			if (!email) exitWithError('--email is required');
			const result = await client.broadcasts.sendTest(id, { email });
			printResult(result, () => `test sent to ${email}`);
			return;
		}
		default:
			exitWithError(
				`Unknown broadcasts subcommand: ${sub}. Run \`poststack broadcasts --help\`.`,
			);
	}
}
