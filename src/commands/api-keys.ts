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
poststack api-keys <list|get|create|rotate|delete> [options]

  list                              List API keys (secrets are not shown)
  get <id>                          Get key detail
  create --name <name>              Create a new key
         --permission <full_access|sending_access>   default: full_access
  rotate <id>                       Revoke <id> and create a new key with the same name+permission.
                                    The new plaintext key is printed once.
  delete <id>                       Revoke an API key
`;

function parseId(arg: string | undefined): number {
	if (!arg) exitWithError('API key id is required');
	const id = Number(arg);
	if (!Number.isInteger(id)) exitWithError('API key id must be an integer');
	return id;
}

function resolvePermission(flag: string | undefined): 'full_access' | 'sending_access' {
	if (!flag) return 'full_access';
	if (flag === 'full_access' || flag === 'sending_access') return flag;
	exitWithError('--permission must be one of: full_access, sending_access');
}

export async function runApiKeysCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'list': {
			const result = await client.apiKeys.list();
			printTable(
				result.keys,
				['id', 'name', 'keyPrefix', 'permission', 'lastUsedAt'],
				result,
			);
			return;
		}
		case 'get': {
			const key = await client.apiKeys.get(parseId(args[0]));
			printDetail(key);
			return;
		}
		case 'create': {
			const name = consumeFlag(args, '--name');
			const permission = resolvePermission(consumeFlag(args, '--permission'));
			if (!name) exitWithError('--name is required');
			const key = await client.apiKeys.create({ name, permission });
			const plaintext = (key as unknown as { key?: string }).key;
			printResult(key, () =>
				plaintext
					? `API key created. Save this — it will not be shown again:\n  ${plaintext}`
					: `created: id=${key.id}`,
			);
			return;
		}
		case 'rotate': {
			// SDK exposes revoke() but no atomic rotate. Approximate by reading
			// the existing key's name+permission, creating a fresh one, then
			// revoking the old. The new plaintext is the only deliverable.
			const id = parseId(args[0]);
			const existing = await client.apiKeys.get(id);
			const created = await client.apiKeys.create({
				name: existing.name,
				permission: existing.permission,
			});
			await client.apiKeys.revoke(id);
			const plaintext = (created as unknown as { key?: string }).key;
			printResult({ ...created, revokedId: id }, () =>
				plaintext
					? `Rotated. New key (save now — not shown again):\n  ${plaintext}\nRevoked old id=${id}`
					: `rotated: new id=${created.id}, revoked id=${id}`,
			);
			return;
		}
		case 'delete': {
			const id = parseId(args[0]);
			const result = await client.apiKeys.revoke(id);
			printResult(result, () => `deleted: ${id}`);
			return;
		}
		default:
			exitWithError(
				`Unknown api-keys subcommand: ${sub}. Run \`poststack api-keys --help\`.`,
			);
	}
}
