import type { PostStack } from '@poststack.dev/sdk';

import {
	consumeFlag,
	consumeHelpFlag,
	exitWithError,
	printCommandHelp,
	printDetail,
} from '../output.ts';

const HELP = `
poststack email-validations validate --email <email>

Validate an email address (syntax + MX + disposable/role/free heuristics).
`;

export async function runEmailValidationsCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'validate': {
			const email = consumeFlag(args, '--email') ?? args[0];
			if (!email) exitWithError('--email <address> is required');
			const result = await client.emailValidations.validate(email);
			printDetail(result);
			return;
		}
		default:
			exitWithError(
				`Unknown email-validations subcommand: ${sub}. Run \`poststack email-validations --help\`.`,
			);
	}
}
