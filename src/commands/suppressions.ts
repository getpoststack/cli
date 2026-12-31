import { readFileSync } from 'node:fs';

import type { PostStack } from '@poststack.dev/sdk';
import type { SuppressionReason } from '@poststack.dev/sdk';

import {
	consumeFlag,
	consumeHelpFlag,
	consumePaginationFlags,
	exitWithError,
	printCommandHelp,
	printResult,
	printTable,
} from '../output.ts';

const HELP = `
poststack suppressions <list|add|remove|stats|import|export> [options]

  list                                List suppressions (--page N --limit N)
  add --email <email>                 Add a suppression
       [--reason <reason>]            hard_bounce|complaint|manual|unsubscribe (default manual)
  remove <email>                      Remove a suppression
  stats                               Counts by reason
  import --file <path> [--reason <reason>]
                                      Suppress every address in a file (one per line, or
                                      CSV "email,reason"; up to 10,000). Lines without a
                                      reason get --reason (default manual)
  export                              The whole list as CSV on stdout
`;

const REASONS: SuppressionReason[] = ['hard_bounce', 'complaint', 'manual', 'unsubscribe'];

export async function runSuppressionsCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'list': {
			const { page, per_page } = consumePaginationFlags(args);
			const result = await client.suppressions.list({ page, per_page });
			printTable(result.data, ['id', 'email', 'reason', 'createdAt'], result);
			return;
		}
		case 'add': {
			const email = consumeFlag(args, '--email');
			const reasonFlag = consumeFlag(args, '--reason');
			if (!email) exitWithError('--email is required');
			if (reasonFlag && !REASONS.includes(reasonFlag as SuppressionReason)) {
				exitWithError(`--reason must be one of: ${REASONS.join(', ')}`);
			}
			// The API requires a reason; default to "manual" when omitted.
			const result = await client.suppressions.add({
				email,
				reason: reasonFlag ? (reasonFlag as SuppressionReason) : 'manual',
			});
			printResult(result, () => `suppressed: ${email}`);
			return;
		}
		case 'remove': {
			const email = args[0];
			if (!email) exitWithError('Usage: poststack suppressions remove <email>');
			const result = await client.suppressions.remove(email);
			printResult(result, () => `removed: ${email}`);
			return;
		}
		case 'stats': {
			const stats = await client.suppressions.stats();
			printResult(stats, () =>
				Object.entries(stats)
					.map(([reason, n]) => `${reason}: ${n}`)
					.join('\n'),
			);
			return;
		}
		case 'import': {
			const file = consumeFlag(args, '--file');
			const fallback = consumeFlag(args, '--reason') ?? 'manual';
			if (!file) exitWithError('--file is required');
			if (!REASONS.includes(fallback as SuppressionReason)) {
				exitWithError(`--reason must be one of: ${REASONS.join(', ')}`);
			}
			const entries = readFileSync(file, 'utf8')
				.split(/\r?\n/)
				.map((line) => line.split(',').map((c) => c.trim().replace(/^"|"$/g, '')))
				.filter(([email]) => email && email.includes('@'))
				.map(([email, reason]) => ({
					email: email ?? '',
					reason: REASONS.includes(reason as SuppressionReason)
						? (reason as SuppressionReason)
						: (fallback as SuppressionReason),
				}));
			if (entries.length === 0) exitWithError(`No addresses found in ${file}`);
			if (entries.length > 10_000) exitWithError('At most 10,000 addresses per import');
			const result = await client.suppressions.import({ entries });
			printResult(
				result,
				() =>
					`added: ${result.added}, already listed: ${result.skipped}, invalid: ${result.invalid.length}`,
			);
			return;
		}
		case 'export': {
			process.stdout.write(await client.suppressions.exportCsv());
			return;
		}
		default:
			exitWithError(
				`Unknown suppressions subcommand: ${sub}. Run \`poststack suppressions --help\`.`,
			);
	}
}
