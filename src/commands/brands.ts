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
poststack brands <list|get|current|create|rename|delete> [options]

  list                          List the team's brands
  get <brd_…>                   Get a brand
  current                       The brand a brand-scoped API key belongs to
  create --name <name>          Create a brand (its own audience, senders and pages)
  rename <brd_…> --name <name>  Rename a brand
  delete <brd_…>                Delete a brand
`;

function requireId(arg: string | undefined): string {
	if (!arg) exitWithError('Brand id (brd_…) is required');
	return arg;
}

export async function runBrandsCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'list': {
			const result = await client.brands.list();
			printTable(result.brands, ['publicId', 'name', 'createdAt'], result);
			return;
		}
		case 'get': {
			const { brand } = await client.brands.get(requireId(args[0]));
			printDetail(brand);
			return;
		}
		case 'current': {
			const { brand } = await client.brands.current();
			if (!brand) {
				printResult({ brand }, () => 'team key: not scoped to a brand');
				return;
			}
			printDetail(brand);
			return;
		}
		case 'create': {
			const name = consumeFlag(args, '--name');
			if (!name) exitWithError('--name is required');
			const { brand } = await client.brands.create({ name });
			printResult(brand, () => `created: ${brand.publicId}`);
			return;
		}
		case 'rename': {
			const id = requireId(args.shift());
			const name = consumeFlag(args, '--name');
			if (!name) exitWithError('--name is required');
			const { brand } = await client.brands.update(id, { name });
			printResult(brand, () => `renamed: ${brand.publicId} → ${brand.name}`);
			return;
		}
		case 'delete': {
			const id = requireId(args[0]);
			const result = await client.brands.delete(id);
			printResult(result, () => `deleted: ${id}`);
			return;
		}
		default:
			exitWithError(`Unknown brands subcommand: ${sub}. Run \`poststack brands --help\`.`);
	}
}
