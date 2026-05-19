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
poststack webhooks <list|get|create|delete|test> [options]

  list                                List webhooks
  get <id>                            Get webhook by id
  create --url <url> --events <csv>   Create a webhook
                                      (events comma-separated, e.g.
                                       email.delivered,email.bounced)
  delete <id>                         Delete webhook
  test <id>                           Trigger a test delivery
`;

function parseId(arg: string | undefined): number {
	if (!arg) exitWithError('Webhook id is required');
	const id = Number(arg);
	if (!Number.isInteger(id)) exitWithError('Webhook id must be an integer');
	return id;
}

export async function runWebhooksCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'list': {
			const result = await client.webhooks.list();
			printTable(result.webhooks, ['id', 'url', 'events', 'active', 'createdAt'], result);
			return;
		}
		case 'get': {
			const webhook = await client.webhooks.get(parseId(args[0]));
			printDetail(webhook);
			return;
		}
		case 'create': {
			const url = consumeFlag(args, '--url');
			const eventsCsv = consumeFlag(args, '--events');
			if (!url) exitWithError('--url is required');
			if (!eventsCsv) exitWithError('--events is required (comma-separated list)');
			const events = eventsCsv
				.split(',')
				.map((e) => e.trim())
				.filter(Boolean);
			if (events.length === 0) exitWithError('--events list is empty');
			const result = await client.webhooks.create({ url, events });
			printResult(
				result,
				() =>
					`created: id=${result.webhook.id}\nsigning secret (store this — only shown once): ${result.signingSecret}`,
			);
			return;
		}
		case 'delete': {
			const id = parseId(args[0]);
			const result = await client.webhooks.delete(id);
			printResult(result, () => `deleted: ${id}`);
			return;
		}
		case 'test': {
			const id = parseId(args[0]);
			const result = await client.webhooks.test(id);
			printResult(result, () => `test queued for webhook ${id}`);
			return;
		}
		default:
			exitWithError(
				`Unknown webhooks subcommand: ${sub}. Run \`poststack webhooks --help\`.`,
			);
	}
}
