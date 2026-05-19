import type { PostStack } from '@poststack.dev/sdk';

import {
	consumeFlag,
	consumeHelpFlag,
	exitWithError,
	printCommandHelp,
	printDetail,
	printResult,
	printTable,
} from '../output.ts';

const HELP = `
poststack segments <list|get|create|delete> [options]

  list                          List segments
  get <id>                      Get segment by id
  create --name <name>          Create a segment
  delete <id>                   Delete segment
`;

function requireId(arg: string | undefined): string {
	if (!arg) exitWithError('Segment id is required');
	return arg;
}

export async function runSegmentsCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'list': {
			const result = await client.segments.list();
			printTable(result.segments, ['id', 'name', 'contactCount', 'createdAt'], result);
			return;
		}
		case 'get': {
			const segment = await client.segments.get(requireId(args[0]));
			printDetail(segment);
			return;
		}
		case 'create': {
			const name = consumeFlag(args, '--name');
			if (!name) exitWithError('--name is required');
			const segment = await client.segments.create({ name });
			printResult(segment, () => `created: ${segment.id}`);
			return;
		}
		case 'delete': {
			const id = requireId(args[0]);
			const result = await client.segments.delete(id);
			printResult(result, () => `deleted: ${id}`);
			return;
		}
		default:
			exitWithError(
				`Unknown segments subcommand: ${sub}. Run \`poststack segments --help\`.`,
			);
	}
}
