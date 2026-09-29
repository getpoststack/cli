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
poststack webhooks <list|get|create|update|rotate-secret|delete|test> [options]

  list                                List webhooks
  get <id>                            Get webhook by id
  create --url <url> --events <csv>   Create a webhook
                                      (events comma-separated, e.g.
                                       email.delivered,email.bounced)
  update <id> [--url <url>]           Update a webhook's url, events,
         [--events <csv>]             and/or active status
         [--active <true|false>]
  rotate-secret <id>                  Rotate the signing secret (new
                [--grace-hours <n>]   secret shown once). The old secret
                                      keeps verifying for n hours and
                                      deliveries are signed with both;
                                      default 24, max 168, 0 for an
                                      immediate cutover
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
		case 'update': {
			const id = parseId(args[0]);
			const url = consumeFlag(args, '--url');
			const eventsCsv = consumeFlag(args, '--events');
			const activeFlag = consumeFlag(args, '--active');
			const input: { url?: string; events?: string[]; enabled?: boolean } = {};
			if (url) input.url = url;
			if (eventsCsv) {
				const events = eventsCsv
					.split(',')
					.map((e) => e.trim())
					.filter(Boolean);
				if (events.length === 0) exitWithError('--events list is empty');
				input.events = events;
			}
			if (activeFlag !== undefined) {
				if (activeFlag !== 'true' && activeFlag !== 'false') {
					exitWithError('--active must be true or false');
				}
				input.enabled = activeFlag === 'true';
			}
			if (Object.keys(input).length === 0) {
				exitWithError('Provide at least one of --url, --events, --active');
			}
			const webhook = await client.webhooks.update(id, input);
			printResult(webhook, () => `updated: ${id}`);
			return;
		}
		case 'rotate-secret': {
			const id = parseId(args[0]);
			const graceFlag = consumeFlag(args, '--grace-hours');
			let graceHours: number | undefined;
			// Presence, not truthiness: `--grace-hours 0` is the immediate
			// cutover you ask for when the old secret has leaked, and dropping
			// it would silently hand that secret the default 24h window.
			if (graceFlag !== undefined) {
				graceHours = Number(graceFlag);
				if (!Number.isInteger(graceHours) || graceHours < 0 || graceHours > 168) {
					exitWithError('--grace-hours must be an integer between 0 and 168');
				}
			}
			const result = await client.webhooks.rotateSecret(
				id,
				graceHours !== undefined ? { graceHours } : undefined,
			);
			printResult(result, () => {
				const expiresAt = result.webhook.previousSecretExpiresAt;
				const grace = expiresAt
					? `old secret stays valid until ${expiresAt} (deliveries are signed with both)`
					: 'old secret is dead as of now (immediate cutover)';
				return `rotated webhook ${id}\nnew signing secret (store this — only shown once): ${result.signingSecret}\n${grace}`;
			});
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
