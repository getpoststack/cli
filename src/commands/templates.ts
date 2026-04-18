import type { PostStack } from '@poststack.dev/sdk';

import { consumeJsonFlag, exitWithError, renderTable } from '../output.ts';

export async function runTemplatesCommand(args: string[], client: PostStack): Promise<void> {
	const sub = args[0];
	const json = consumeJsonFlag(args);

	switch (sub) {
		case 'list': {
			const result = await client.templates.list();
			if (json) {
				process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
				return;
			}
			process.stdout.write(
				`${renderTable(result.data as unknown as Record<string, unknown>[], [
					'id',
					'name',
					'subject',
					'published',
				])}\n`,
			);
			return;
		}
		default:
			exitWithError('Usage: poststack templates list');
	}
}
