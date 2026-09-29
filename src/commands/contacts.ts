import type { PostStack } from '@poststack.dev/sdk';
import type { UpdateContactInput } from '@poststack.dev/sdk';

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
poststack contacts <list|get|create|update|delete|suppress|export> [options]

  list                          List contacts (--page N --limit N --search X)
  get <id>                      Get contact by id
  create --email <email>        Create a contact (--name "First Last")
  update <id> [flags]           Update contact (--first-name, --last-name, --unsubscribed)
  delete <id>                   Delete contact
  suppress <id>                 Unsubscribe (mark contact as unsubscribed)
  export                        Export all contacts as CSV to stdout (e.g. > contacts.csv)
`;

function requireId(arg: string | undefined): string {
	if (!arg) exitWithError('Contact id is required');
	return arg;
}

export async function runContactsCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'list': {
			const { page, per_page } = consumePaginationFlags(args);
			const search = consumeFlag(args, '--search');
			const result = await client.contacts.list({
				page,
				per_page,
				...(search ? { search } : {}),
			});
			printTable(
				result.data,
				['id', 'email', 'firstName', 'lastName', 'unsubscribed'],
				result,
			);
			return;
		}
		case 'get': {
			const contact = await client.contacts.get(requireId(args[0]));
			printDetail(contact);
			return;
		}
		case 'create': {
			const email = consumeFlag(args, '--email');
			const name = consumeFlag(args, '--name');
			if (!email) exitWithError('--email is required');
			const [firstName, ...rest] = (name ?? '').split(' ');
			const contact = await client.contacts.create({
				email,
				...(firstName ? { first_name: firstName } : {}),
				...(rest.length > 0 ? { last_name: rest.join(' ') } : {}),
			});
			printResult(contact, () => `created: ${contact.id}`);
			return;
		}
		case 'update': {
			const id = requireId(args[0]);
			args.shift();
			const firstName = consumeFlag(args, '--first-name');
			const lastName = consumeFlag(args, '--last-name');
			const unsubFlag = consumeFlag(args, '--unsubscribed');
			const input: UpdateContactInput = {};
			if (firstName !== undefined) input.first_name = firstName;
			if (lastName !== undefined) input.last_name = lastName;
			if (unsubFlag !== undefined) input.unsubscribed = unsubFlag === 'true';
			if (Object.keys(input).length === 0) {
				exitWithError('Provide at least one of --first-name, --last-name, --unsubscribed');
			}
			const contact = await client.contacts.update(id, input);
			printResult(contact, () => `updated: ${contact.id}`);
			return;
		}
		case 'delete': {
			const id = requireId(args[0]);
			const result = await client.contacts.delete(id);
			printResult(result, () => `deleted: ${id}`);
			return;
		}
		case 'suppress': {
			const id = requireId(args[0]);
			const contact = await client.contacts.unsubscribe(id);
			printResult(contact, () => `unsubscribed: ${contact.id}`);
			return;
		}
		case 'export': {
			// Raw CSV straight to stdout so it can be redirected to a file.
			const csv = await client.contacts.exportCsv();
			process.stdout.write(csv.endsWith('\n') ? csv : `${csv}\n`);
			return;
		}
		default:
			exitWithError(
				`Unknown contacts subcommand: ${sub}. Run \`poststack contacts --help\`.`,
			);
	}
}
