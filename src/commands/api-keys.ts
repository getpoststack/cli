import type { PostStack } from '@poststack.dev/sdk';

import { consumeFlag, consumeJsonFlag, exitWithError, renderTable } from '../output.ts';

export async function runApiKeysCommand(args: string[], client: PostStack): Promise<void> {
	const sub = args[0];
	const json = consumeJsonFlag(args);

	switch (sub) {
		case 'list': {
			const result = await client.apiKeys.list();
			if (json) {
				process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
				return;
			}
			process.stdout.write(
				`${renderTable(result.keys as unknown as Record<string, unknown>[], [
					'id',
					'name',
					'key_prefix',
					'last_used_at',
				])}\n`,
			);
			return;
		}
		case 'create': {
			const name = consumeFlag(args, '--name');
			const permissionFlag = consumeFlag(args, '--permission');
			if (!name) exitWithError('--name is required');
			const permission =
				permissionFlag === 'sending_access' ? 'sending_access' : 'full_access';
			const result = await client.apiKeys.create({ name, permission });
			// The plaintext key is only available in the create response — print
			// it prominently so the user knows to capture it.
			if (json) {
				process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
			} else {
				const key = (result as unknown as { key?: string }).key ?? '<see response>';
				process.stdout.write(
					`API key created. Save this — it will not be shown again:\n  ${key}\n`,
				);
			}
			return;
		}
		default:
			exitWithError('Usage: poststack api-keys <list|create> [...]');
	}
}
