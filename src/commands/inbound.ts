import { writeFile } from 'node:fs/promises';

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
poststack inbound <list|get|attachments|download|draft-reply|reply|forward> [options]

  list                                List inbound emails (--page N --limit N --domain <name>)
  get <id>                            Get inbound email by numeric id
  attachments <id>                    List attachments for an inbound email
  download <id> <aid> --output <file> Download an attachment to a file
  draft-reply <id>                    Build a reply skeleton (suggested from,
                                      subject, salutation, quoted original,
                                      threading headers); sends nothing
    --tone <formal|friendly|casual>   salutation style (default friendly)
  reply <id>                          Reply to an inbound email
    --from <addr>                     verified sender (required)
    --html <html>  | --text <text>    body (at least one)
    --cc <addr[,addr...]>             copy recipients
    --bcc <addr[,addr...]>            blind-copy recipients
  forward <id>                        Forward an inbound email
    --from <addr>                     verified sender (required)
    --to <addr[,addr...]>             recipients (required)
    --cc <addr[,addr...]>             copy recipients
    --bcc <addr[,addr...]>            blind-copy recipients
    --message <text>                  optional note
`;

function parseId(arg: string | undefined, label = 'Inbound email id'): number {
	if (!arg) exitWithError(`${label} is required`);
	const id = Number(arg);
	if (!Number.isInteger(id)) exitWithError(`${label} must be an integer`);
	return id;
}

const TONES = ['formal', 'friendly', 'casual'] as const;
type Tone = (typeof TONES)[number];

function isTone(value: string): value is Tone {
	return (TONES as readonly string[]).includes(value);
}

/** Split a comma-separated address flag; `undefined` when the flag is absent. */
export function parseAddressList(flag: string, value: string | undefined): string[] | undefined {
	if (value === undefined) return undefined;
	const list = value
		.split(',')
		.map((t) => t.trim())
		.filter(Boolean);
	if (list.length === 0) exitWithError(`${flag} must list at least one address`);
	return list;
}

export async function runInboundCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'list': {
			const domain = consumeFlag(args, '--domain');
			const { page, per_page } = consumePaginationFlags(args);
			const result = await client.inboundEmails.list({
				page,
				per_page,
				...(domain ? { domain } : {}),
			});
			printTable(
				result.data,
				['id', 'fromAddress', 'toAddress', 'subject', 'createdAt'],
				result,
			);
			return;
		}
		case 'get': {
			const result = await client.inboundEmails.get(parseId(args[0]));
			printDetail(result);
			return;
		}
		case 'attachments': {
			const attachments = await client.inboundEmails.listAttachments(parseId(args[0]));
			printTable(attachments, ['id', 'filename', 'contentType', 'size', 'createdAt']);
			return;
		}
		case 'download': {
			const id = parseId(args[0]);
			const aid = parseId(args[1], 'Attachment id');
			const output = consumeFlag(args, '--output');
			if (!output) exitWithError('--output <file> is required');
			const bytes = await client.inboundEmails.downloadAttachment(id, aid);
			await writeFile(output, bytes);
			printResult({ saved: output, bytes: bytes.byteLength }, () => `saved: ${output}`);
			return;
		}
		case 'draft-reply': {
			const id = parseId(args[0]);
			const tone = consumeFlag(args, '--tone');
			if (tone !== undefined && !isTone(tone)) {
				exitWithError('--tone must be formal, friendly or casual');
			}
			const draft = await client.inboundEmails.draftReply(id, tone ? { tone } : {});
			printDetail(draft);
			return;
		}
		case 'reply': {
			const id = parseId(args[0]);
			const from = consumeFlag(args, '--from');
			const html = consumeFlag(args, '--html');
			const text = consumeFlag(args, '--text');
			const cc = parseAddressList('--cc', consumeFlag(args, '--cc'));
			const bcc = parseAddressList('--bcc', consumeFlag(args, '--bcc'));
			if (!from) exitWithError('--from is required');
			if (!html && !text) exitWithError('Provide --html and/or --text');
			const result = await client.inboundEmails.reply(id, {
				from,
				...(html ? { html } : {}),
				...(text ? { text } : {}),
				...(cc ? { cc } : {}),
				...(bcc ? { bcc } : {}),
			});
			printResult(result, () => `reply queued: ${result.id}`);
			return;
		}
		case 'forward': {
			const id = parseId(args[0]);
			const from = consumeFlag(args, '--from');
			const toFlag = consumeFlag(args, '--to');
			const message = consumeFlag(args, '--message');
			const cc = parseAddressList('--cc', consumeFlag(args, '--cc'));
			const bcc = parseAddressList('--bcc', consumeFlag(args, '--bcc'));
			if (!from) exitWithError('--from is required');
			if (!toFlag) exitWithError('--to is required');
			const to = parseAddressList('--to', toFlag) ?? [];
			const result = await client.inboundEmails.forward(id, {
				from,
				to,
				...(cc ? { cc } : {}),
				...(bcc ? { bcc } : {}),
				...(message ? { message } : {}),
			});
			printResult(result, () => `forward queued: ${result.id}`);
			return;
		}
		default:
			exitWithError(`Unknown inbound subcommand: ${sub}. Run \`poststack inbound --help\`.`);
	}
}
