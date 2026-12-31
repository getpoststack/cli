import type { PostStack } from '@poststack.dev/sdk';

import {
	consumeFlag,
	consumeHelpFlag,
	exitWithError,
	printCommandHelp,
	printDetail,
} from '../output.ts';

const HELP = `
poststack allowance [get] [--brand <brd_…|none>]

  get                           What you can send now: the daily (rolling 24 h) and monthly
                                limits, used, remaining, the 30-day complaint rate and holds.
                                --brand judges that brand's complaint rate and holds.

  To raise the allowance for a list you are moving here, use "Request a lift" on
  the dashboard's billing page; a person reviews every request.
`;

export async function runAllowanceCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args)) printCommandHelp(HELP);
	const sub = args[0] && !args[0].startsWith('--') ? args.shift() : 'get';
	const brand = consumeFlag(args, '--brand');
	if (sub !== 'get') {
		exitWithError(`Unknown subcommand: ${sub}. See \`poststack allowance --help\`.`);
	}
	printDetail(await client.sendingAllowance.get(brand ? { brand_id: brand } : undefined));
}
