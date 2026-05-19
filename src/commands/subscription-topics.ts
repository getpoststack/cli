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
poststack subscription-topics <list|get|create> [options]

  list                                List subscription topics
  get <id>                            Get topic by id (resolved from list)
  create --name <name>                Create a topic
         [--description <desc>]
`;

export async function runSubscriptionTopicsCommand(
	args: string[],
	client: PostStack,
): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'list': {
			const result = await client.subscriptionTopics.list();
			printTable(result.topics, ['id', 'name', 'description', 'createdAt'], result);
			return;
		}
		case 'get': {
			const idArg = args[0];
			if (!idArg) exitWithError('Usage: poststack subscription-topics get <id>');
			const id = Number(idArg);
			if (!Number.isInteger(id)) exitWithError('Topic id must be an integer');
			// SDK has no .get(); resolve via list() — fine because the resource is small.
			const result = await client.subscriptionTopics.list();
			const topic = result.topics.find((t) => t.id === id);
			if (!topic) exitWithError(`No subscription topic with id ${id}`);
			printDetail(topic);
			return;
		}
		case 'create': {
			const name = consumeFlag(args, '--name');
			const description = consumeFlag(args, '--description');
			if (!name) exitWithError('--name is required');
			const result = await client.subscriptionTopics.create({
				name,
				...(description ? { description } : {}),
			});
			printResult(result, () => `created: id=${result.topic.id}`);
			return;
		}
		default:
			exitWithError(
				`Unknown subscription-topics subcommand: ${sub}. Run \`poststack subscription-topics --help\`.`,
			);
	}
}
