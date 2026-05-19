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
poststack domains <list|get|create|verify|delete> [options]

  list                 List sending domains
  get <id>             Get domain detail
  create --name <host> Add a new sending domain
  verify <id>          Trigger DNS verification
  delete <id>          Remove a domain
`;

function parseId(arg: string | undefined): number {
	if (!arg) exitWithError('Domain id is required');
	const id = Number(arg);
	if (!Number.isInteger(id)) exitWithError('Domain id must be an integer');
	return id;
}

export async function runDomainsCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'list': {
			const result = await client.domains.list();
			printTable(result.domains, ['id', 'name', 'status', 'region', 'createdAt'], result);
			return;
		}
		case 'get': {
			const domain = await client.domains.get(parseId(args[0]));
			printDetail(domain);
			return;
		}
		case 'create': {
			const name = consumeFlag(args, '--name');
			if (!name) exitWithError('--name is required');
			const domain = await client.domains.create({ name });
			printResult(domain, () => `created: id=${domain.id} status=${domain.status}`);
			return;
		}
		case 'verify': {
			const domain = await client.domains.verify(parseId(args[0]));
			printResult(domain, () => `status: ${domain.status}`);
			return;
		}
		case 'delete': {
			const id = parseId(args[0]);
			const result = await client.domains.delete(id);
			printResult(result, () => `deleted: ${id}`);
			return;
		}
		default:
			exitWithError(`Unknown domains subcommand: ${sub}. Run \`poststack domains --help\`.`);
	}
}
