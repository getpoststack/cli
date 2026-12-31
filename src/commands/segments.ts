import type { PostStack, SegmentRules } from '@poststack.dev/sdk';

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
poststack segments <list|get|create|update|delete|members|growth|broadcasts|add-contacts|remove-contact> [options]

  list                          List segments
  get <id>                      Get segment by id
  create --name <name>          Create a segment (manual without --rules)
    --rules '<json>'            Make it dynamic: { "operator": "and"|"or",
                                "conditions": [...] }, each entry a condition
                                { field, comparator, value } or another group,
                                3 levels deep and 50 conditions at most.
                                Fields include tag, segment (seg_…), topic
                                (top_…), broadcastReceived / broadcastOpened /
                                broadcastClicked (bc_…), workflow (wf_…) with
                                equals / not_equals, and clickedUrl (contains)
  update <id> [--name <name>] [--rules '<json>' | --rules none]
                                Rename and/or replace the rules (none = manual)
  delete <id>                   Delete segment
  members <id> [--page <n>] [--per-page <n>]
                                The contacts in a segment
  growth <id> [--days <n>]      Members per day (manual segments only)
  broadcasts <id>               Broadcasts that target the segment
  add-contacts <id> --contacts <con_…,con_…>
                                Add contacts to a manual segment (up to 1,000)
  remove-contact <id> <con_…>   Remove one contact from a manual segment
`;

function intFlag(args: string[], flag: string): number | undefined {
	const raw = consumeFlag(args, flag);
	if (raw === undefined) return undefined;
	const n = Number(raw);
	if (!Number.isInteger(n) || n < 1) exitWithError(`${flag} must be a positive integer`);
	return n;
}

function parseRules(flag: string): SegmentRules {
	try {
		const parsed: unknown = JSON.parse(flag);
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
			throw new Error('not an object');
		}
		return parsed as SegmentRules;
	} catch {
		return exitWithError(
			'--rules must be a JSON object: { "operator": "and", "conditions": [...] }',
		);
	}
}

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
			const rulesFlag = consumeFlag(args, '--rules');
			const segment = await client.segments.create({
				name,
				...(rulesFlag ? { rules: parseRules(rulesFlag) } : {}),
			});
			printResult(segment, () => `created: ${segment.id}`);
			return;
		}
		case 'update': {
			const id = requireId(args.shift());
			const name = consumeFlag(args, '--name');
			const rulesFlag = consumeFlag(args, '--rules');
			if (!name && !rulesFlag) exitWithError('Pass --name and/or --rules');
			const segment = await client.segments.update(id, {
				...(name ? { name } : {}),
				...(rulesFlag
					? { rules: rulesFlag === 'none' ? null : parseRules(rulesFlag) }
					: {}),
			});
			printResult(segment, () => `updated: ${segment.id}`);
			return;
		}
		case 'delete': {
			const id = requireId(args[0]);
			const result = await client.segments.delete(id);
			printResult(result, () => `deleted: ${id}`);
			return;
		}
		case 'members': {
			const id = requireId(args.shift());
			const page = intFlag(args, '--page');
			const perPage = intFlag(args, '--per-page');
			const result = await client.segments.members(id, {
				...(page !== undefined ? { page } : {}),
				...(perPage !== undefined ? { per_page: perPage } : {}),
			});
			printTable(result.data, ['publicId', 'email', 'firstName', 'lastName'], result);
			return;
		}
		case 'growth': {
			const id = requireId(args.shift());
			const result = await client.segments.growth(id, intFlag(args, '--days'));
			if (!result.available) {
				printResult(result, () => 'rule-based segment: no stored growth history');
				return;
			}
			printTable(result.daily, ['date', 'members'], result);
			return;
		}
		case 'broadcasts': {
			const result = await client.segments.broadcasts(requireId(args[0]));
			printDetail(result);
			return;
		}
		case 'add-contacts': {
			const id = requireId(args.shift());
			const list = consumeFlag(args, '--contacts');
			if (!list) exitWithError('--contacts <con_…,con_…> is required');
			const contactIds = list
				.split(',')
				.map((s) => s.trim())
				.filter(Boolean);
			const result = await client.segments.addContacts(id, { contact_ids: contactIds });
			printResult(result, () => `added: ${result.added}`);
			return;
		}
		case 'remove-contact': {
			const id = requireId(args[0]);
			const contact = args[1];
			if (!contact) exitWithError('Usage: poststack segments remove-contact <id> <con_…>');
			const result = await client.segments.removeContact(id, contact);
			printResult(result, () => `removed: ${contact}`);
			return;
		}
		default:
			exitWithError(
				`Unknown segments subcommand: ${sub}. Run \`poststack segments --help\`.`,
			);
	}
}
