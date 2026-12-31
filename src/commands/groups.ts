import { readFileSync } from 'node:fs';

import type {
	CreateMailGroupInput,
	MailGroupPostPolicy,
	MailGroupReplyTo,
	MailGroupWithMembers,
	PostStack,
} from '@poststack.dev/sdk';

import {
	consumeFlag,
	consumeHelpFlag,
	consumePaginationFlags,
	exitWithError,
	printCommandHelp,
	printResult,
	printTable,
} from '../output.ts';
import { parseDomainId } from './mailboxes.ts';

const HELP = `
poststack groups <list|get|create|update|delete|add-member|update-member|remove-member> [options]

  list                                List group addresses (--page N --limit N)
  get <id>                            A group (grp_…) and its members
  create                              Create a group
    --domain-id <id>                  verified domain with inbound mail on
    --local-part <name>               the part before the @ (required)
    --name <name>                     display name (required)
    --post-policy <p>                 anyone | organisation | members | moderators
    --reply-to <sender|group>         where Reply goes (default sender)
    --subject-prefix <text>           e.g. "[Sales]"
    --from-file <file.json|->         or the whole CreateMailGroupInput as JSON
  update <id>                         --name, --post-policy, --reply-to,
                                      --subject-prefix ("" clears),
                                      --archive-mailbox <mb_…|"">
  delete <id>                         Delete a group
  add-member <id> <mb_…|address>      --moderator, --send-as
  update-member <id> <memberId>       --role <member|moderator>,
                                      --send-as <true|false>
  remove-member <id> <memberId>       Remove a member
`;

function requireArg(value: string | undefined, what: string): string {
	if (!value) exitWithError(`${what} is required`);
	return value;
}

function printGroup(group: MailGroupWithMembers): void {
	printTable(group.members, ['id', 'address', 'kind', 'role', 'canSendAs'], { group });
}

const blank = (v: string | undefined) => (v === undefined ? undefined : v.trim() === '' ? null : v);

export async function runGroupsCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'list': {
			const { page, per_page } = consumePaginationFlags(args);
			const result = await client.mailGroups.list({ page, per_page });
			printTable(result.data, ['id', 'address', 'name', 'postPolicy', 'memberCount'], result);
			return;
		}
		case 'get': {
			printGroup(await client.mailGroups.get(requireArg(args[0], 'Group id (grp_…)')));
			return;
		}
		case 'create': {
			const file = consumeFlag(args, '--from-file');
			let input: CreateMailGroupInput;
			if (file !== undefined) {
				input = JSON.parse(
					readFileSync(file === '-' ? 0 : file, 'utf-8'),
				) as CreateMailGroupInput;
			} else {
				const policy = consumeFlag(args, '--post-policy');
				const replyTo = consumeFlag(args, '--reply-to');
				const prefix = consumeFlag(args, '--subject-prefix');
				input = {
					domainId: parseDomainId(
						requireArg(consumeFlag(args, '--domain-id'), '--domain-id'),
					),
					localPart: requireArg(consumeFlag(args, '--local-part'), '--local-part'),
					name: requireArg(consumeFlag(args, '--name'), '--name'),
					...(policy ? { postPolicy: policy as MailGroupPostPolicy } : {}),
					...(replyTo ? { replyTo: replyTo as MailGroupReplyTo } : {}),
					...(prefix ? { subjectPrefix: prefix } : {}),
				};
			}
			const group = await client.mailGroups.create(input);
			printResult(group, () => `created: ${group.address} (${group.id})`);
			return;
		}
		case 'update': {
			const id = requireArg(args.shift(), 'Group id (grp_…)');
			const policy = consumeFlag(args, '--post-policy');
			const replyTo = consumeFlag(args, '--reply-to');
			const name = consumeFlag(args, '--name');
			const prefix = blank(consumeFlag(args, '--subject-prefix'));
			const archive = blank(consumeFlag(args, '--archive-mailbox'));
			const group = await client.mailGroups.update(id, {
				...(name ? { name } : {}),
				...(policy ? { postPolicy: policy as MailGroupPostPolicy } : {}),
				...(replyTo ? { replyTo: replyTo as MailGroupReplyTo } : {}),
				...(prefix !== undefined ? { subjectPrefix: prefix } : {}),
				...(archive !== undefined ? { archiveMailboxId: archive } : {}),
			});
			printResult(group, () => `updated: ${group.address}`);
			return;
		}
		case 'delete': {
			const id = requireArg(args[0], 'Group id (grp_…)');
			printResult(await client.mailGroups.delete(id), () => `deleted: ${id}`);
			return;
		}
		case 'add-member': {
			const moderator = args.includes('--moderator');
			const sendAs = args.includes('--send-as');
			const [id, who] = args.filter((a) => !a.startsWith('--'));
			const member = requireArg(who, 'A mailbox id (mb_…) or an address');
			printGroup(
				await client.mailGroups.addMembers(requireArg(id, 'Group id (grp_…)'), [
					{
						...(member.startsWith('mb_') ? { mailboxId: member } : { address: member }),
						role: moderator ? 'moderator' : 'member',
						canSendAs: sendAs,
					},
				]),
			);
			return;
		}
		case 'update-member': {
			const role = consumeFlag(args, '--role');
			const sendAs = consumeFlag(args, '--send-as');
			const [id, memberId] = args;
			printGroup(
				await client.mailGroups.updateMember(
					requireArg(id, 'Group id (grp_…)'),
					Number(requireArg(memberId, 'Member id')),
					{
						...(role ? { role: role as 'member' | 'moderator' } : {}),
						...(sendAs !== undefined ? { canSendAs: sendAs === 'true' } : {}),
					},
				),
			);
			return;
		}
		case 'remove-member': {
			const [id, memberId] = args;
			printGroup(
				await client.mailGroups.removeMember(
					requireArg(id, 'Group id (grp_…)'),
					Number(requireArg(memberId, 'Member id')),
				),
			);
			return;
		}
		default:
			exitWithError(`Unknown groups subcommand: ${sub ?? ''}`);
	}
}
