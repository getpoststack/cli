import type { PostStack } from '@poststack.dev/sdk';

import {
	consumeBoolFlag,
	consumeFlag,
	consumeHelpFlag,
	exitWithError,
	printCommandHelp,
	printDetail,
	printResult,
	printTable,
} from '../output.ts';

const HELP = `
poststack domains <list|get|create|update|verify|delete> [options]

  list                 List sending domains
  get <id>             Get domain detail
  create --name <host> Add a new sending domain
  update <id> --webmail-host <host>
                       Serve webmail at the domain's own address (e.g.
                       mail.example.com); publish the "webmail" CNAME it adds,
                       and optionally the "webmail_www" one (www.<host>), which
                       forwards people who type www. to the address
  update <id> --clear-webmail-host
                       Stop serving webmail at the domain's own address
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
		case 'update': {
			const id = parseId(args[0]);
			const host = consumeFlag(args, '--webmail-host');
			const clear = consumeBoolFlag(args, '--clear-webmail-host');
			if (host !== undefined && clear) {
				exitWithError('Pass --webmail-host or --clear-webmail-host, not both');
			}
			if (host === undefined && !clear) {
				exitWithError(
					'Nothing to update: pass --webmail-host <host> or --clear-webmail-host',
				);
			}
			let webmailHost: string | null = null;
			if (!clear) {
				if (!host) exitWithError('--webmail-host needs a hostname');
				webmailHost = host;
			}
			const domain = await client.domains.update(id, { webmail_host: webmailHost });
			printResult(domain, () => {
				if (!domain.webmailHost) return 'webmail host: cleared';
				const lines = [
					`webmail host: ${domain.webmailHost} (publish its "webmail" CNAME, then run \`poststack domains verify ${id}\`)`,
				];
				for (const r of domain.dnsRecords) {
					if (r.purpose === 'webmail') lines.push(`  CNAME  ${r.name}  ->  ${r.value}`);
				}
				for (const r of domain.dnsRecords) {
					if (r.purpose === 'webmail_www') {
						lines.push(
							`  CNAME  ${r.name}  ->  ${r.value}   (optional, catches people who type www.)`,
						);
					}
				}
				return lines.join('\n');
			});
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
