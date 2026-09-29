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
poststack suppressions <list|add|remove> [options]

  list                                List suppressions (--page N --limit N)
  add --email <email>                 Add a suppression
       [--reason <reason>]            hard_bounce|complaint|manual|unsubscribe (default manual)
  remove <email>                      Remove a suppression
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
		default:
			exitWithError(
				`Unknown suppressions subcommand: ${sub}. Run \`poststack suppressions --help\`.`,
			);
	}
}
