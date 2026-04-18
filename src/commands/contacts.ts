import type { PostStack } from '@poststack.dev/sdk';

import { consumeFlag, consumeJsonFlag, exitWithError, renderTable } from '../output.ts';

export async function runContactsCommand(args: string[], client: PostStack): Promise<void> {
	const sub = args[0];
	const json = consumeJsonFlag(args);

	switch (sub) {
		case 'list': {
			const limit = consumeFlag(args, '--limit');
			const result = await client.contacts.list(
				limit ? { per_page: Number(limit) } : undefined,
			);
			if (json) {
				process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
				return;
			}
			process.stdout.write(
				`${renderTable(result.data as unknown as Record<string, unknown>[], [
					'id',
					'email',
					'first_name',
					'last_name',
					'subscribed',
				])}\n`,
			);
			return;
		}
		case 'create': {
			const email = consumeFlag(args, '--email');
			const name = consumeFlag(args, '--name');
			if (!email) exitWithError('--email is required');
			const [firstName, ...rest] = (name ?? '').split(' ');
			const result = await client.contacts.create({
				email,
				...(firstName ? { first_name: firstName } : {}),
				...(rest.length > 0 ? { last_name: rest.join(' ') } : {}),
			});
			if (json) {
				process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
			} else {
				process.stdout.write(`created: ${(result as { id: string }).id}\n`);
			}
			return;
		}
		default:
			exitWithError('Usage: poststack contacts <list|create> [...]');
	}
}
