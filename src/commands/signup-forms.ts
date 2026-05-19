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
poststack signup-forms <list|get|create> [options]

  list                                List signup forms (--page N --limit N)
  get <id>                            Get signup form by id (publicId or numeric)
  create --name <name>                Create a signup form
        [--segment-id <id>]
        [--topic-id <id>]
`;

function requireId(arg: string | undefined): string {
	if (!arg) exitWithError('Signup form id is required');
	return arg;
}

export async function runSignupFormsCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'list': {
			const { page, per_page } = consumePaginationFlags(args);
			const result = await client.signupForms.list({ page, per_page });
			printTable(
				result.data,
				['id', 'publicId', 'name', 'active', 'submissionCount', 'createdAt'],
				result,
			);
			return;
		}
		case 'get': {
			const form = await client.signupForms.get(requireId(args[0]));
			printDetail(form);
			return;
		}
		case 'create': {
			const name = consumeFlag(args, '--name');
			const segmentIdStr = consumeFlag(args, '--segment-id');
			const topicIdStr = consumeFlag(args, '--topic-id');
			if (!name) exitWithError('--name is required');
			const segment_id = segmentIdStr ? Number(segmentIdStr) : undefined;
			const topic_id = topicIdStr ? Number(topicIdStr) : undefined;
			if (segmentIdStr && !Number.isInteger(segment_id)) {
				exitWithError('--segment-id must be an integer');
			}
			if (topicIdStr && !Number.isInteger(topic_id)) {
				exitWithError('--topic-id must be an integer');
			}
			const form = await client.signupForms.create({
				name,
				...(segment_id !== undefined ? { segment_id } : {}),
				...(topic_id !== undefined ? { topic_id } : {}),
			});
			printResult(form, () => `created: ${form.publicId}`);
			return;
		}
		default:
			exitWithError(
				`Unknown signup-forms subcommand: ${sub}. Run \`poststack signup-forms --help\`.`,
			);
	}
}
