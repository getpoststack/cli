import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';

import type { MailArchiveHoldScope, MailArchiveSearchQuery, PostStack } from '@poststack.dev/sdk';

import {
	consumeBoolFlag,
	consumeFlag,
	consumeHelpFlag,
	exitWithError,
	printCommandHelp,
	printResult,
	printTable,
} from '../output.ts';

const HELP = `
poststack mail-archive <status|policy|unpolicy|hold|release|sweep|search|download|export> [options]

Keep every message your mailboxes send and receive for N years, whatever is
deleted in the mailboxes, and preserve mail under a legal hold. Needs a key
with mail-archive:manage. Every call is written to the team's audit log.

  status                              Policies, holds and covered mailboxes
  policy --years <n|forever>          Set the team default retention
    [--domain <id|name>]              ...or one domain's
    [--lock]                          Lock it: never shorter, never removed
  unpolicy <arp_…>                    Remove a policy (locked ones cannot be)
  hold --name <name> --scope <team|domain|mailbox>
    [--domain <id|name>] [--mailbox <address>] [--reason <text>]
                                      Place a legal hold
  release <lh_…> [--note <text>]      Release a hold
  sweep [--mailbox <address>]         Archive the mailboxes' current mail now
  search [--q <words>] [--mailbox <a>] [--from <a>] [--to <a>]
         [--after <YYYY-MM-DD>] [--before <YYYY-MM-DD>] [--limit <n>]
  download <id> --out <file.eml>      One archived message, exactly as kept
  export --out <file.mbox> [search filters]
                                      Everything the search matches, as mbox
`;

function filters(args: string[]): MailArchiveSearchQuery {
	const out: MailArchiveSearchQuery = {};
	for (const key of ['q', 'mailbox', 'from', 'to', 'after', 'before'] as const) {
		const value = consumeFlag(args, `--${key}`);
		if (value) out[key] = value;
	}
	return out;
}

async function toFile(stream: ReadableStream<Uint8Array>, path: string): Promise<void> {
	await pipeline(
		Readable.fromWeb(stream as unknown as NodeReadableStream<Uint8Array>),
		createWriteStream(path),
	);
}

export async function runMailArchiveCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'status': {
			const overview = await client.mailArchive.get();
			printResult(overview, () =>
				[
					overview.enabled ? 'Archiving is on.' : 'Archiving is off.',
					...overview.policies.map(
						(p) =>
							`policy ${p.id}  ${p.domain?.name ?? 'every domain'}: ${p.retentionYears === null ? 'forever' : `${p.retentionYears} years`}${p.locked ? '  (locked)' : ''}`,
					),
					...overview.holds
						.filter((h) => h.active)
						.map(
							(h) =>
								`hold   ${h.id}  ${h.name}: ${h.scope === 'team' ? 'whole team' : h.scope === 'domain' ? (h.domain?.name ?? '?') : (h.mailbox ?? '?')}`,
						),
					`${overview.totals.messages} messages archived, ${overview.mailboxes.length} mailboxes covered`,
				].join('\n'),
			);
			return;
		}
		case 'policy': {
			const yearsRaw = consumeFlag(args, '--years');
			const domain = consumeFlag(args, '--domain');
			const lock = consumeBoolFlag(args, '--lock');
			if (!yearsRaw) exitWithError('--years <n|forever> is required');
			const retentionYears = yearsRaw === 'forever' ? null : Number(yearsRaw);
			if (
				retentionYears !== null &&
				(!Number.isInteger(retentionYears) || retentionYears < 1)
			)
				exitWithError('--years must be a whole number of years, or forever');
			const { policy } = await client.mailArchive.setPolicy({
				retentionYears,
				...(domain ? { domainId: domain } : {}),
				...(lock ? { lock: true } : {}),
			});
			printResult(
				{ policy },
				() =>
					`${policy.id}  ${policy.domain?.name ?? 'every domain'}: ${policy.retentionYears === null ? 'forever' : `${policy.retentionYears} years`}${policy.locked ? '  (locked)' : ''}`,
			);
			return;
		}
		case 'unpolicy': {
			const id = args[0];
			if (!id) exitWithError('A policy id (arp_…) is required');
			printResult(await client.mailArchive.deletePolicy(id), () => `removed ${id}`);
			return;
		}
		case 'hold': {
			const name = consumeFlag(args, '--name');
			const scope = consumeFlag(args, '--scope') as MailArchiveHoldScope | undefined;
			const domainId = consumeFlag(args, '--domain');
			const mailbox = consumeFlag(args, '--mailbox');
			const reason = consumeFlag(args, '--reason');
			if (!name) exitWithError('--name is required');
			if (scope !== 'team' && scope !== 'domain' && scope !== 'mailbox')
				exitWithError('--scope must be team, domain or mailbox');
			const { hold } = await client.mailArchive.placeHold({
				name,
				scope,
				...(domainId ? { domainId } : {}),
				...(mailbox ? { mailbox } : {}),
				...(reason ? { reason } : {}),
			});
			printResult({ hold }, () => `placed ${hold.id}  ${hold.name}`);
			return;
		}
		case 'release': {
			const id = args.shift();
			const note = consumeFlag(args, '--note');
			if (!id) exitWithError('A hold id (lh_…) is required');
			const { hold } = await client.mailArchive.releaseHold(id, note);
			printResult({ hold }, () => `released ${hold.id}  ${hold.name}`);
			return;
		}
		case 'sweep': {
			const mailbox = consumeFlag(args, '--mailbox');
			const result = await client.mailArchive.sweep(mailbox);
			printResult(result, () => `archiving ${result.queued} mailbox(es) now`);
			return;
		}
		case 'search': {
			const limitRaw = consumeFlag(args, '--limit');
			const result = await client.mailArchive.search({
				...filters(args),
				...(limitRaw ? { limit: Number(limitRaw) } : {}),
			});
			printTable(
				result.messages.map((m) => ({
					id: m.id,
					date: (m.sentAt ?? m.archivedAt).slice(0, 16),
					from: m.from ?? '',
					subject: m.subject ?? '',
					held: m.held ? 'yes' : '',
				})),
				['id', 'date', 'from', 'subject', 'held'],
				result,
			);
			return;
		}
		case 'download': {
			const id = args.shift();
			const out = consumeFlag(args, '--out');
			if (!id || !out) exitWithError('Usage: download <id> --out <file.eml>');
			const bytes = await client.mailArchive.downloadMessage(id);
			await toFile(new Blob([new Uint8Array(bytes)]).stream(), out);
			printResult(
				{ id, out, bytes: bytes.length },
				() => `wrote ${out} (${bytes.length} bytes)`,
			);
			return;
		}
		case 'export': {
			const out = consumeFlag(args, '--out');
			if (!out) exitWithError('--out <file.mbox> is required');
			await toFile(await client.mailArchive.export(filters(args)), out);
			printResult({ out }, () => `wrote ${out}`);
			return;
		}
		default:
			exitWithError(`Unknown subcommand: ${sub ?? ''}`);
	}
}
