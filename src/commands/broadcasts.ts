import { readFileSync } from 'node:fs';

import type { BroadcastPerformanceMetric, PostStack } from '@poststack.dev/sdk';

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
poststack broadcasts <list|get|create|update|send|unschedule|stop-repeat|sales|cancel|duplicate|delete|count|checklist|test|end-ab-test|pick-winner|variant-stats|non-openers|non-clickers|resend|performance|leaderboard|links|timeline|export> [options]

  list                          List broadcasts (--page N --limit N)
  get <id>                      Get broadcast by id
  create                        Create a broadcast
    --segment-id <id>           recipients: one segment, or
    --segment-ids <a,b,…>       several (their union); one of the two is required
    --exclude-segment-ids <a,…> leave out anyone in these segments
    --from <email>              (required)
    --subject <subject>         (required)
    --preheader <text>          hidden inbox preview text
    --html <body>               inline HTML
    --html-file <path>          HTML from a file
    --template <tpl_id>         send a template's PUBLISHED version instead
    --text <body>               plaintext alternative
    --name <name>               internal label
    --scheduled-at <iso8601>    schedule for later
    --repeat <interval>         weekly, every_two_weeks or monthly
    --repeat-timezone <zone>    whose clock it keeps (default UTC)
    --track-opens <on|off>      override the sending domain's open tracking
    --track-clicks <on|off>     override the sending domain's click tracking
    --utm-source <s>            tag every http(s) link with UTM parameters
    --utm-medium <m>            (any --utm-* flag turns tagging on; defaults
    --utm-campaign <c>          poststack / email / a slug of the name)
  update <id>                   Edit a draft or scheduled broadcast; only the flags
                                you pass change (--from --subject --preheader --html
                                --html-file --text --name --scheduled-at
                                --repeat --repeat-timezone
                                --segment-id --template)
  send <id>                     Send a draft (or schedule it, with scheduled_at)
  unschedule <id>               Scheduled → draft (refused once sending started)
  stop-repeat <id>              End a repeating series; the one waiting becomes a draft
  sales <id>                    What it sold, from the orders your shop reports
  cancel <id>                   Cancel a queued or sending broadcast. PERMANENT:
                                a cancelled broadcast cannot be resumed.
  duplicate <id>                Copy into a new draft (content, audience, settings)
  delete <id>                   Delete a draft (or a cancelled one that reached nobody)
  count --segment-ids <a,b,…>   How many contacts an audience reaches now
    --exclude-segment-ids <a,…>
    --topic <top_id>
    --brand <brd_id>
  checklist <id>                Pre-send checklist (exits 1 when a blocking
                                item fails — send would refuse)
  test <id> --to <a,b,…>        Send test copies to up to 5 addresses
    --contact <con_id>          merge every copy as this contact (default: the
                                brand's contact at each address, else sample values)
    --variant <name>            A/B: only this variant (default: every variant)
  end-ab-test <id>              A/B: run the automatic winner pick now
  pick-winner <id> --variant-id <n>
                                A/B: pick the winner by hand (ids from
                                \`get\`/variant stats); refused once one is picked
  variant-stats <id>            A/B: per-variant sends, opens, clicks and the winner
  non-openers <id> [--limit <n>]
  non-clickers <id> [--limit <n>]
                                Delivered recipients who did not open / click
                                (con_… ids; count is the true total)
  resend <id> [--target non_openers|non_clickers] [--subject <s>]
                                New draft to the ones who did not engage
  performance <id>              Delivered, human opens/clicks, unsubscribes,
                                complaints and rates (all over delivered)
  leaderboard                   Rank sent broadcasts
    --metric <m>                open_rate | click_rate (default) |
                                unsubscribe_rate (worst first) | delivered |
                                sent_at (most recent first)
    --since <iso8601>           sent at or after
    --limit <n>                 default 20, max 100
    --brand <brd_id|none>       one brand's broadcasts
  links <id>                    Human clicks per link
  timeline <id> [--bucket hour|day]
                                First opens/clicks per hour (default) or day
  export <id>                   One CSV row per recipient, to stdout

NOTE
  Broadcasts cannot be paused or resumed. There is no \`pause\`: it used to
  be an alias for \`cancel\`, which stops a send for good. To stop a
  scheduled broadcast without losing it, use \`unschedule\`.
`;

/** `on`/`off` flag value → boolean; undefined when absent. */
function onOff(value: string | undefined, flag: string): boolean | undefined {
	if (value === undefined) return undefined;
	if (value === 'on') return true;
	if (value === 'off') return false;
	return exitWithError(`${flag} takes on or off`);
}

function repeatOf(value: string | undefined): 'weekly' | 'every_two_weeks' | 'monthly' | undefined {
	if (value === undefined) return undefined;
	if (value === 'weekly' || value === 'every_two_weeks' || value === 'monthly') return value;
	return exitWithError('--repeat takes weekly, every_two_weeks or monthly');
}

function requireId(arg: string | undefined): string {
	if (!arg) exitWithError('Broadcast id is required');
	return arg;
}

/** `a,b , c` → ['a','b','c']; undefined when the flag is absent. */
function list(value: string | undefined): string[] | undefined {
	if (value === undefined) return undefined;
	return value
		.split(',')
		.map((v) => v.trim())
		.filter(Boolean);
}

function readHtml(args: string[]): string | undefined {
	const inline = consumeFlag(args, '--html');
	const file = consumeFlag(args, '--html-file');
	if (file) {
		try {
			return readFileSync(file, 'utf-8');
		} catch (err: unknown) {
			exitWithError(
				`Could not read --html-file: ${err instanceof Error ? err.message : String(err)}`,
			);
		}
	}
	return inline;
}

export async function runBroadcastsCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'list': {
			const { page, per_page } = consumePaginationFlags(args);
			const result = await client.broadcasts.list({ page, per_page });
			printTable(
				result.data,
				['id', 'publicId', 'subject', 'status', 'totalRecipients', 'createdAt'],
				result,
			);
			return;
		}
		case 'get': {
			const result = await client.broadcasts.get(requireId(args[0]));
			printDetail(result);
			return;
		}
		case 'create': {
			const segmentId = consumeFlag(args, '--segment-id');
			const segmentIds = list(consumeFlag(args, '--segment-ids'));
			const excludeIds = list(consumeFlag(args, '--exclude-segment-ids'));
			const from = consumeFlag(args, '--from');
			const subject = consumeFlag(args, '--subject');
			const preheader = consumeFlag(args, '--preheader');
			const html = readHtml(args);
			const template = consumeFlag(args, '--template');
			const text = consumeFlag(args, '--text');
			const name = consumeFlag(args, '--name');
			const scheduledAt = consumeFlag(args, '--scheduled-at');
			const repeat = repeatOf(consumeFlag(args, '--repeat'));
			const repeatTimezone = consumeFlag(args, '--repeat-timezone');
			const trackOpens = onOff(consumeFlag(args, '--track-opens'), '--track-opens');
			const trackClicks = onOff(consumeFlag(args, '--track-clicks'), '--track-clicks');
			const utmSource = consumeFlag(args, '--utm-source');
			const utmMedium = consumeFlag(args, '--utm-medium');
			const utmCampaign = consumeFlag(args, '--utm-campaign');
			if (!segmentId && !segmentIds?.length) {
				exitWithError('--segment-id or --segment-ids is required');
			}
			if (!from) exitWithError('--from is required');
			if (!subject) exitWithError('--subject is required');
			if (!html && !text && !template) {
				exitWithError('Provide --html, --html-file, --template or --text');
			}
			if (html && template) exitWithError('Give --html or --template, not both');
			const result = await client.broadcasts.create({
				...(segmentId ? { segment_id: segmentId } : {}),
				...(segmentIds?.length ? { segment_ids: segmentIds } : {}),
				...(excludeIds?.length ? { exclude_segment_ids: excludeIds } : {}),
				from,
				subject,
				...(preheader ? { preheader } : {}),
				...(template ? { template_id: template } : {}),
				...(html ? { html } : {}),
				...(text ? { text } : {}),
				...(name ? { name } : {}),
				...(scheduledAt ? { scheduled_at: scheduledAt } : {}),
				...(repeat ? { repeat } : {}),
				...(repeatTimezone ? { repeat_timezone: repeatTimezone } : {}),
				...(trackOpens !== undefined ? { track_opens: trackOpens } : {}),
				...(trackClicks !== undefined ? { track_clicks: trackClicks } : {}),
				...(utmSource || utmMedium || utmCampaign
					? {
							utm: {
								...(utmSource ? { source: utmSource } : {}),
								...(utmMedium ? { medium: utmMedium } : {}),
								...(utmCampaign ? { campaign: utmCampaign } : {}),
							},
						}
					: {}),
			});
			printResult(result, () => `created: ${result.publicId}`);
			return;
		}
		case 'update': {
			const id = requireId(args[0]);
			args.shift();
			const segmentId = consumeFlag(args, '--segment-id');
			const from = consumeFlag(args, '--from');
			const subject = consumeFlag(args, '--subject');
			const preheader = consumeFlag(args, '--preheader');
			const html = readHtml(args);
			const template = consumeFlag(args, '--template');
			const text = consumeFlag(args, '--text');
			const name = consumeFlag(args, '--name');
			const scheduledAt = consumeFlag(args, '--scheduled-at');
			const repeat = repeatOf(consumeFlag(args, '--repeat'));
			const repeatTimezone = consumeFlag(args, '--repeat-timezone');
			if (html && template) exitWithError('Give --html or --template, not both');
			const input = {
				...(segmentId ? { segment_id: segmentId } : {}),
				...(from ? { from } : {}),
				...(subject ? { subject } : {}),
				...(preheader !== undefined ? { preheader } : {}),
				...(template ? { template_id: template } : {}),
				...(html !== undefined ? { html } : {}),
				...(text !== undefined ? { text } : {}),
				...(name !== undefined ? { name } : {}),
				...(scheduledAt ? { scheduled_at: scheduledAt } : {}),
				...(repeat ? { repeat } : {}),
				...(repeatTimezone ? { repeat_timezone: repeatTimezone } : {}),
			};
			if (Object.keys(input).length === 0) exitWithError('Nothing to update: pass a flag');
			const result = await client.broadcasts.update(id, input);
			printResult(result, () => `updated: ${result.publicId}`);
			return;
		}
		case 'send': {
			const id = requireId(args[0]);
			const result = await client.broadcasts.send(id);
			printResult(result, () => `sending: ${id}`);
			return;
		}
		case 'pause':
			exitWithError(
				'broadcasts pause is not supported: a broadcast cannot be paused. `poststack broadcasts cancel <id>` stops it PERMANENTLY (it cannot be resumed).',
			);
			return;
		case 'cancel': {
			const id = requireId(args[0]);
			const result = await client.broadcasts.cancel(id);
			printResult(result, () => `cancelled: ${id}`);
			return;
		}
		case 'unschedule': {
			const id = requireId(args[0]);
			const result = await client.broadcasts.unschedule(id);
			printResult(result, () => `back to draft: ${id}`);
			return;
		}
		case 'stop-repeat': {
			const result = await client.broadcasts.stopRepeat(requireId(args[0]));
			printResult(result, () =>
				result.draft_id ? `stopped; now a draft: ${result.draft_id}` : 'stopped',
			);
			return;
		}
		case 'sales': {
			const result = await client.broadcasts.sales(requireId(args[0]));
			printResult(result, () =>
				result.orders === 0
					? 'no orders counted'
					: result.totals
							.map(
								(t) => `${t.net} ${t.currency} after refunds, ${t.orders} order(s)`,
							)
							.join('\n'),
			);
			return;
		}
		case 'duplicate': {
			const result = await client.broadcasts.duplicate(requireId(args[0]));
			printResult(result, () => `created: ${result.publicId}`);
			return;
		}
		case 'delete': {
			const id = requireId(args[0]);
			const result = await client.broadcasts.delete(id);
			printResult(result, () => `deleted: ${id}`);
			return;
		}
		case 'count': {
			const segmentIds = list(consumeFlag(args, '--segment-ids'));
			const excludeIds = list(consumeFlag(args, '--exclude-segment-ids'));
			const topic = consumeFlag(args, '--topic');
			const brand = consumeFlag(args, '--brand');
			if (!segmentIds?.length) exitWithError('--segment-ids is required');
			const result = await client.broadcasts.countRecipients({
				segment_ids: segmentIds,
				...(excludeIds?.length ? { exclude_segment_ids: excludeIds } : {}),
				...(topic ? { topic_id: topic } : {}),
				...(brand ? { brand_id: brand } : {}),
			});
			printResult(result, () => `${result.count} recipients`);
			return;
		}
		case 'resume':
			exitWithError(
				`broadcasts ${sub} is not supported by the PostStack API. See \`poststack broadcasts --help\`.`,
			);
			return;
		case 'checklist': {
			const result = await client.broadcasts.checklist(requireId(args[0]));
			printResult(result, () => {
				const mark = { pass: 'ok  ', warn: 'warn', fail: 'FAIL', skipped: 'skip' } as const;
				const lines = result.items.map((i) => `${mark[i.status]}  ${i.label}: ${i.detail}`);
				lines.push(result.ready ? 'ready to send' : 'NOT ready: fix the FAIL items first');
				return lines.join('\n');
			});
			if (!result.ready) process.exitCode = 1;
			return;
		}
		case 'test': {
			const id = requireId(args[0]);
			args.shift();
			// --email is the original single-address flag; --to takes up to 5.
			const to = [
				...(list(consumeFlag(args, '--to')) ?? []),
				...(list(consumeFlag(args, '--email')) ?? []),
			];
			const contactId = consumeFlag(args, '--contact');
			const variant = consumeFlag(args, '--variant');
			if (to.length === 0) exitWithError('--to is required');
			const result = await client.broadcasts.sendTest(id, {
				to,
				...(contactId ? { contact_id: contactId } : {}),
				...(variant ? { variant } : {}),
			});
			printResult(result, () => {
				const sent = result.sent.map(
					(s) => `sent: ${s.email}${s.variant ? ` (${s.variant})` : ''}`,
				);
				const failed = result.failed.map(
					(f) => `refused: ${f.email}${f.variant ? ` (${f.variant})` : ''} — ${f.error}`,
				);
				return [...sent, ...failed].join('\n');
			});
			return;
		}
		case 'performance': {
			const result = await client.broadcasts.performance(requireId(args[0]));
			printDetail(result.broadcast);
			return;
		}
		case 'leaderboard': {
			const metric = consumeFlag(args, '--metric');
			const since = consumeFlag(args, '--since');
			const limit = consumeFlag(args, '--limit');
			const brand = consumeFlag(args, '--brand');
			if (
				metric !== undefined &&
				!['open_rate', 'click_rate', 'unsubscribe_rate', 'delivered', 'sent_at'].includes(
					metric,
				)
			) {
				exitWithError(
					'--metric must be open_rate, click_rate, unsubscribe_rate, delivered or sent_at',
				);
			}
			const result = await client.broadcasts.listPerformance({
				...(metric ? { metric: metric as BroadcastPerformanceMetric } : {}),
				...(since ? { since } : {}),
				...(limit ? { limit: Number(limit) } : {}),
				...(brand ? { brand_id: brand } : {}),
			});
			printTable(
				result.broadcasts,
				[
					'id',
					'subject',
					'delivered',
					'open_rate',
					'click_rate',
					'unsubscribe_rate',
					'complained',
				],
				result,
			);
			return;
		}
		case 'links': {
			const links = await client.broadcasts.links(requireId(args[0]));
			printTable(links, ['unique_clicks', 'total_clicks', 'url']);
			return;
		}
		case 'timeline': {
			const id = requireId(args[0]);
			args.shift();
			const bucket = consumeFlag(args, '--bucket');
			if (bucket !== undefined && bucket !== 'hour' && bucket !== 'day') {
				exitWithError('--bucket must be hour or day');
			}
			const result = await client.broadcasts.timeline(id, {
				...(bucket ? { bucket: bucket as 'hour' | 'day' } : {}),
			});
			printTable(result.points, ['t', 'opens', 'clicks', 'machine_opens'], result);
			return;
		}
		case 'end-ab-test': {
			const id = requireId(args[0]);
			const result = await client.broadcasts.endAbTest(id);
			printResult(result, () => `winner pick running now: ${id}`);
			return;
		}
		case 'variant-stats': {
			printDetail(await client.broadcasts.getVariantStats(requireId(args[0])));
			return;
		}
		case 'non-openers':
		case 'non-clickers': {
			const id = requireId(args.shift());
			const limitFlag = consumeFlag(args, '--limit');
			const limit = limitFlag === undefined ? undefined : Number(limitFlag);
			if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
				exitWithError('--limit must be a positive integer');
			}
			const options = limit !== undefined ? { limit } : {};
			const result =
				sub === 'non-openers'
					? await client.broadcasts.nonOpeners(id, options)
					: await client.broadcasts.nonClickers(id, options);
			printTable(result.contacts, ['id', 'email', 'first_name', 'last_name'], result);
			return;
		}
		case 'resend': {
			const id = requireId(args.shift());
			const target = consumeFlag(args, '--target');
			const subject = consumeFlag(args, '--subject');
			if (target !== undefined && target !== 'non_openers' && target !== 'non_clickers') {
				exitWithError('--target must be non_openers or non_clickers');
			}
			const result = await client.broadcasts.resend(id, {
				...(target !== undefined ? { target } : {}),
				...(subject !== undefined ? { subject } : {}),
			});
			printResult(
				result,
				() =>
					`draft ${result.broadcast.id} to ${result.recipientCount} recipient(s) (segment ${result.segment.id}); review it, then \`broadcasts send\``,
			);
			return;
		}
		case 'pick-winner': {
			const id = requireId(args[0]);
			const variantId = Number(consumeFlag(args, '--variant-id'));
			if (!Number.isInteger(variantId) || variantId <= 0) {
				exitWithError('--variant-id <n> is required');
			}
			const result = await client.broadcasts.pickAbWinner(id, variantId);
			printResult(result, () => `winner: variant ${result.winner_variant_id}`);
			return;
		}
		case 'export': {
			process.stdout.write(await client.broadcasts.exportCsv(requireId(args[0])));
			return;
		}
		default:
			exitWithError(
				`Unknown broadcasts subcommand: ${sub}. Run \`poststack broadcasts --help\`.`,
			);
	}
}
