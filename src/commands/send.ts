import { readFileSync } from 'node:fs';

import type { PostStack } from '@poststack.dev/sdk';

import { consumeFlag, exitWithError } from '../output.ts';

/**
 * `poststack send` — fire off a single transactional email.
 *
 * Body sources, in order of precedence:
 *   --html "<p>...</p>"            inline HTML
 *   --html-file path/to/body.html  read HTML from disk
 *   --text "..."                   plaintext alternative
 *
 * `--from` is optional and falls back to POSTSTACK_FROM env. We do not
 * default to a fake address — better to fail loudly than send from the
 * wrong domain.
 */
export async function runSendCommand(args: string[], client: PostStack): Promise<void> {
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
	if (!bodyHtml && !text) {
		exitWithError('Provide --html, --html-file, or --text');
	}

	const result = await client.emails.send({
		from,
		to: [to],
		subject,
		...(bodyHtml ? { html: bodyHtml } : {}),
		...(text ? { text } : {}),
		...(tag ? { tags: [tag] } : {}),
	});

	process.stdout.write(`sent: ${result.id}\n`);
}
