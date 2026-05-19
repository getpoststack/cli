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
poststack mailboxes <list|get|create|delete> [options]

  list                                List mailboxes (--page N --limit N)
  get <id>                            Get mailbox by id
  create                              Create a mailbox
    --domain-id <id>                  parent domain (required)
    --local-part <name>               local-part (e.g. "hello") (required)
    --password <password>             initial password (required)
    --display-name <name>             optional friendly name
    --quota-bytes <n>                 optional quota in bytes
  delete <id>                         Delete mailbox
`;

function parseId(arg: string | undefined): number {
	if (!arg) exitWithError('Mailbox id is required');
	const id = Number(arg);
	if (!Number.isInteger(id)) exitWithError('Mailbox id must be an integer');
	return id;
}

export async function runMailboxesCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'list': {
			const { page, per_page } = consumePaginationFlags(args);
			const result = await client.mailboxes.list({ page, per_page });
			printTable(
				result.data,
				['id', 'emailAddress', 'displayName', 'status', 'createdAt'],
				result,
			);
			return;
		}
		case 'get': {
			const result = await client.mailboxes.get(parseId(args[0]));
			printDetail(result);
			return;
		}
		case 'create': {
			const domainIdStr = consumeFlag(args, '--domain-id');
			const localPart = consumeFlag(args, '--local-part');
			const password = consumeFlag(args, '--password');
			const displayName = consumeFlag(args, '--display-name');
			const quotaStr = consumeFlag(args, '--quota-bytes');
			if (!domainIdStr) exitWithError('--domain-id is required');
			if (!localPart) exitWithError('--local-part is required');
			if (!password) exitWithError('--password is required');
			const domainId = Number(domainIdStr);
			if (!Number.isInteger(domainId)) exitWithError('--domain-id must be an integer');
			const quotaBytes = quotaStr ? Number(quotaStr) : undefined;
			if (quotaStr && !Number.isFinite(quotaBytes)) {
				exitWithError('--quota-bytes must be a number');
			}
			const result = await client.mailboxes.create({
				domainId,
				localPart,
				password,
				...(displayName ? { displayName } : {}),
				...(quotaBytes !== undefined ? { quotaBytes } : {}),
			});
			printResult(result, () => `created: ${result.emailAddress}`);
			return;
		}
		case 'delete': {
			const id = parseId(args[0]);
			const result = await client.mailboxes.delete(id);
			printResult(result, () => `deleted: ${id}`);
			return;
		}
		default:
			exitWithError(
				`Unknown mailboxes subcommand: ${sub}. Run \`poststack mailboxes --help\`.`,
			);
	}
}
