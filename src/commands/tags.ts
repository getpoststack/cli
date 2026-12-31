import type { ContactBulkAction, PostStack } from '@poststack.dev/sdk';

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
poststack tags <list|get|create|rename|delete|add|remove|bulk|bulk-status> [options]

  list [--brand <brd_…|none>] [--search <text>]
                                List tags with their contact counts
  get <tag_id>                  Get a tag
  create --name <name> [--brand <brd_…>]
                                Create a tag
  rename <tag_id> --name <name> Rename a tag
  delete <tag_id>               Delete a tag (it comes off every contact)
  add <contact_id> <tag…>       Tag a contact (tag_… ids or names; new names are created)
  remove <contact_id> <tag…>    Untag a contact
  bulk --action tag|untag|subscribe_topic|unsubscribe_topic
       (--ids <con_…,con_…> | --segment <seg_…> | --all-matching
        [--filter-segment <seg_…>] [--filter-tag <tag_…>] [--search <text>])
       (--tag <tag_…> | --topic <top_…>)
                                One action over many contacts; a segment or --all-matching
                                (every contact of the tag's or topic's brand matching the
                                filters) runs in the background
  bulk-status <cbj_…>           Progress of a background bulk action
`;

const BULK_ACTIONS: readonly ContactBulkAction[] = [
	'tag',
	'untag',
	'subscribe_topic',
	'unsubscribe_topic',
];

export async function runTagsCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'list': {
			const brand = consumeFlag(args, '--brand');
			const search = consumeFlag(args, '--search');
			const result = await client.tags.list({
				...(brand ? { brand_id: brand } : {}),
				...(search ? { search } : {}),
			});
			printTable(result.tags, ['publicId', 'name', 'contactCount', 'createdAt'], result);
			return;
		}
		case 'get': {
			const id = args[0];
			if (!id) exitWithError('Usage: poststack tags get <tag_id>');
			const result = await client.tags.get(id);
			printDetail(result.tag);
			return;
		}
		case 'create': {
			const name = consumeFlag(args, '--name');
			const brand = consumeFlag(args, '--brand');
			if (!name) exitWithError('--name is required');
			const result = await client.tags.create({
				name,
				...(brand ? { brand_id: brand } : {}),
			});
			printResult(result, () => `created: ${result.tag.publicId}`);
			return;
		}
		case 'rename': {
			const name = consumeFlag(args, '--name');
			const id = args[0];
			if (!id || !name) exitWithError('Usage: poststack tags rename <tag_id> --name <name>');
			const result = await client.tags.update(id, { name });
			printResult(result, () => `renamed: ${result.tag.publicId} → ${result.tag.name}`);
			return;
		}
		case 'delete': {
			const id = args[0];
			if (!id) exitWithError('Usage: poststack tags delete <tag_id>');
			const result = await client.tags.delete(id);
			printResult(result, () => `deleted: ${id}`);
			return;
		}
		case 'add':
		case 'remove': {
			const [contactId, ...tags] = args;
			if (!contactId || tags.length === 0) {
				exitWithError(`Usage: poststack tags ${sub} <contact_id> <tag…>`);
			}
			const result =
				sub === 'add'
					? await client.contacts.addTags(contactId, tags)
					: await client.contacts.removeTags(contactId, tags);
			printResult(
				result,
				() =>
					`${result.contact_id}: ${result.tags.map((t) => t.name).join(', ') || '(no tags)'}`,
			);
			return;
		}
		case 'bulk': {
			const action = consumeFlag(args, '--action');
			const ids = consumeFlag(args, '--ids');
			const segment = consumeFlag(args, '--segment');
			const tag = consumeFlag(args, '--tag');
			const topic = consumeFlag(args, '--topic');
			const allMatching = args.includes('--all-matching');
			if (allMatching) args.splice(args.indexOf('--all-matching'), 1);
			const filterSegment = consumeFlag(args, '--filter-segment');
			const filterTag = consumeFlag(args, '--filter-tag');
			const search = consumeFlag(args, '--search');
			if (!action || !(BULK_ACTIONS as readonly string[]).includes(action)) {
				exitWithError(`--action must be one of ${BULK_ACTIONS.join(', ')}`);
			}
			if ([ids, segment, allMatching || undefined].filter(Boolean).length !== 1) {
				exitWithError('Give exactly one of --ids, --segment or --all-matching');
			}
			const result = await client.contacts.bulk({
				action: action as ContactBulkAction,
				...(ids
					? {
							ids: ids
								.split(',')
								.map((s) => s.trim())
								.filter(Boolean),
						}
					: {}),
				...(segment ? { segment_id: segment } : {}),
				...(allMatching
					? {
							filter: {
								...(filterSegment ? { segment_id: filterSegment } : {}),
								...(filterTag ? { tag_id: filterTag } : {}),
								...(search ? { search } : {}),
							},
						}
					: {}),
				...(tag ? { tag_id: tag } : {}),
				...(topic ? { topic_id: topic } : {}),
			});
			printResult(result, () =>
				result.status === 'queued'
					? `queued: job ${result.job_id} (${result.total} contacts)`
					: `done: ${result.changed} changed, ${result.skipped} skipped`,
			);
			return;
		}
		case 'bulk-status': {
			const jobId = args.shift();
			if (!jobId) exitWithError('Usage: poststack tags bulk-status <cbj_…>');
			const job = await client.contacts.getBulkJob(jobId);
			printResult(job, () =>
				[
					`${job.id}  ${job.action}  ${job.status}  ${job.processed}/${job.total} processed, ${job.changed} changed`,
					...(job.error ? [`error: ${job.error}`] : []),
				].join('\n'),
			);
			return;
		}
		default:
			exitWithError(`Unknown tags subcommand: ${sub}. Run \`poststack tags --help\`.`);
	}
}
