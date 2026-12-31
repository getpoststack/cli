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
poststack subscription-topics <list|get|create|update|delete|subscribers|subscribe|unsubscribe|contact> [options]

  list [--brand <brd_…>]              List subscription topics
  get <top_…>                         A topic with its subscriber and opted-out counts
  create --name <name>                Create a topic
         [--description <desc>]
  update <top_…> [--name <name>] [--description <desc|none>]
                                      Rename a topic or change its description
  delete <top_…>                      Delete a topic (its subscriptions go with it)
  subscribers <top_…> [--opted-out] [--page <n>] [--per-page <n>]
                                      Contacts subscribed (or opted out)
  subscribe <con_…> <top_…>           Subscribe a contact to a topic
  unsubscribe <con_…> <top_…>         Unsubscribe a contact from a topic
  contact <con_…>                     A contact's topic subscriptions
`;

function intFlag(args: string[], flag: string): number | undefined {
	const raw = consumeFlag(args, flag);
	if (raw === undefined) return undefined;
	const n = Number(raw);
	if (!Number.isInteger(n) || n < 1) exitWithError(`${flag} must be a positive integer`);
	return n;
}

function requireArg(arg: string | undefined, usage: string): string {
	if (!arg) exitWithError(`Usage: poststack subscription-topics ${usage}`);
	return arg;
}

export async function runSubscriptionTopicsCommand(
	args: string[],
	client: PostStack,
): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'list': {
			const brand = consumeFlag(args, '--brand');
			const result = await client.subscriptionTopics.list(brand ? { brand_id: brand } : {});
			printTable(result.topics, ['publicId', 'name', 'description', 'createdAt'], result);
			return;
		}
		case 'get': {
			printDetail(await client.subscriptionTopics.get(requireArg(args[0], 'get <top_…>')));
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
			printResult(result, () => `created: ${result.topic.publicId}`);
			return;
		}
		case 'update': {
			const id = requireArg(args.shift(), 'update <top_…> [--name] [--description]');
			const name = consumeFlag(args, '--name');
			const description = consumeFlag(args, '--description');
			if (name === undefined && description === undefined) {
				exitWithError('Pass --name and/or --description');
			}
			const result = await client.subscriptionTopics.update(id, {
				...(name !== undefined ? { name } : {}),
				...(description !== undefined
					? { description: description === 'none' ? null : description }
					: {}),
			});
			printResult(result, () => `updated: ${result.topic.publicId}`);
			return;
		}
		case 'delete': {
			const id = requireArg(args[0], 'delete <top_…>');
			const result = await client.subscriptionTopics.delete(id);
			printResult(result, () => `deleted: ${id}`);
			return;
		}
		case 'subscribers': {
			const id = requireArg(args.shift(), 'subscribers <top_…>');
			const optedOut = args.includes('--opted-out');
			const page = intFlag(args, '--page');
			const perPage = intFlag(args, '--per-page');
			const result = await client.subscriptionTopics.listSubscribers(id, {
				...(optedOut ? { subscribed: false } : {}),
				...(page !== undefined ? { page } : {}),
				...(perPage !== undefined ? { per_page: perPage } : {}),
			});
			printTable(result.data, ['contactPublicId', 'email', 'subscribedAt'], result);
			return;
		}
		case 'subscribe':
		case 'unsubscribe': {
			const contact = requireArg(args[0], `${sub} <con_…> <top_…>`);
			const topic = requireArg(args[1], `${sub} <con_…> <top_…>`);
			const result =
				sub === 'subscribe'
					? await client.subscriptionTopics.subscribe(contact, topic)
					: await client.subscriptionTopics.unsubscribe(contact, topic);
			printResult(
				result,
				() => `${sub}d: ${contact} ${sub === 'subscribe' ? 'to' : 'from'} ${topic}`,
			);
			return;
		}
		case 'contact': {
			const contact = requireArg(args[0], 'contact <con_…>');
			const result = await client.subscriptionTopics.getContactSubscriptions(contact);
			printTable(result.subscriptions, Object.keys(result.subscriptions[0] ?? {}), result);
			return;
		}
		default:
			exitWithError(
				`Unknown subscription-topics subcommand: ${sub}. Run \`poststack subscription-topics --help\`.`,
			);
	}
}
