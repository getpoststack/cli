import type { PostStack } from '@poststack.dev/sdk';

import { consumeFlag, consumeJsonFlag, exitWithError, renderTable } from '../output.ts';

export async function runDomainsCommand(args: string[], client: PostStack): Promise<void> {
	const sub = args[0];
	const json = consumeJsonFlag(args);

	switch (sub) {
		case 'list': {
			const result = await client.domains.list();
			if (json) {
				process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
				return;
			}
			process.stdout.write(
				`${renderTable(result.domains as unknown as Record<string, unknown>[], [
					'id',
					'name',
					'status',
					'verified',
				])}\n`,
			);
			return;
		}
		case 'verify': {
			const idArg = args[1];
			if (!idArg) exitWithError('Usage: poststack domains verify <id>');
			const id = Number(idArg);
			if (Number.isNaN(id)) exitWithError('Domain id must be a number');
			const result = await client.domains.verify(id);
			if (json) {
				process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
			} else {
				process.stdout.write(`status: ${(result as { status: string }).status}\n`);
			}
			return;
		}
		case 'create': {
			const name = consumeFlag(args, '--name');
			if (!name) exitWithError('--name is required');
			const result = await client.domains.create({ name });
			if (json) {
				process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
			} else {
				const { id, status } = result as unknown as { id: number; status: string };
				process.stdout.write(`created: id=${id} status=${status}\n`);
			}
			return;
		}
		default:
			exitWithError('Usage: poststack domains <list|verify|create> [...]');
	}
}
