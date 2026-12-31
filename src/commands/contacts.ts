import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

import type { PostStack } from '@poststack.dev/sdk';
import type { ContactImportTarget, UpdateContactInput } from '@poststack.dev/sdk';

import {
	consumeBoolFlag,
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
poststack contacts <list|get|get-by-email|create|upsert|update|delete|suppress|export|growth|import|imports|consent|export-data|erase|journey> [options]

  list                          List contacts (--page N --limit N --search X
                                --pending: only unconfirmed double opt-in)
  get <id>                      Get contact by id
  get-by-email <email>          Get contact by address (--brand <brd_…|none>)
  create --email <email>        Create a contact (--name "First Last")
  update <id> [flags]           Update contact (--first-name, --last-name, --unsubscribed)
  delete <id>                   Delete contact
  suppress <id>                 Unsubscribe (mark contact as unsubscribed)
  upsert --email <email>        Create or update the contact with this address
                                (--first-name, --last-name, --brand <brd_…>, --property key=value)
  export                        Export contacts as CSV to stdout (e.g. > contacts.csv)
                                (--segment <seg_…>, --brand <brd_…|none>)
  import <file.csv> --i-have-permission
                                Import a CSV file in the background (up to 30 MB). Options:
                                  --update            update existing contacts (default: skip them)
                                  --map "Header=target"  repeatable; target is email, first_name,
                                                      last_name, status, property:<name> or ignore
                                  --create-property <name>  repeatable; define it as a text property
                                  --preset mailchimp|kit|brevo|mailerlite
                                  --status subscribed|unsubscribed|cleaned|complained
                                  --brand <brd_…>  --segment <seg_…>  --topic <id> (repeatable)
                                  --wait              poll until it finishes
  imports [list]                List imports (--page N --limit N)
  imports get <imp_…>           Progress and counts of an import
  imports errors <imp_…>        The refused rows as CSV to stdout
  consent <id>                  The contact's consent records (proof of consent)
  export-data <id>              Everything held about the contact, as JSON (GDPR access)
  erase <id> --yes              GDPR erasure: delete the contact, redact it from sent mail,
                                anonymise its consent records. Irreversible.
  growth [--days N] [--brand <brd_id|none>]
                                Daily created / unsubscribed / complained / net
  journey <id>                  The contact's workflow runs and the steps each one took
`;

function consumeRepeated(args: string[], flag: string): string[] {
	const values: string[] = [];
	for (let v = consumeFlag(args, flag); v !== undefined; v = consumeFlag(args, flag)) {
		values.push(v);
	}
	return values;
}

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
			const pending = consumeBoolFlag(args, '--pending');
			const result = await client.contacts.list({
				page,
				per_page,
				...(search ? { search } : {}),
				...(pending ? { pending_confirmation: true } : {}),
			});
			printTable(
				result.data,
				['id', 'email', 'firstName', 'lastName', 'unsubscribed', 'pendingConfirmation'],
				result,
			);
			return;
		}
		case 'get': {
			const contact = await client.contacts.get(requireId(args[0]));
			printDetail(contact);
			return;
		}
		case 'get-by-email': {
			const brand = consumeFlag(args, '--brand');
			const email = args[0];
			if (!email) exitWithError('Email address is required');
			const contact = await client.contacts.getByEmail(
				email,
				brand ? { brand_id: brand } : undefined,
			);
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
		case 'upsert': {
			const email = consumeFlag(args, '--email');
			if (!email) exitWithError('--email is required');
			const firstName = consumeFlag(args, '--first-name');
			const lastName = consumeFlag(args, '--last-name');
			const brand = consumeFlag(args, '--brand');
			const properties: Record<string, string> = {};
			for (const pair of consumeRepeated(args, '--property')) {
				const at = pair.indexOf('=');
				if (at <= 0) exitWithError(`--property takes key=value, got "${pair}"`);
				properties[pair.slice(0, at)] = pair.slice(at + 1);
			}
			const result = await client.contacts.upsert({
				email,
				...(firstName !== undefined ? { first_name: firstName } : {}),
				...(lastName !== undefined ? { last_name: lastName } : {}),
				...(brand ? { brand_id: brand } : {}),
				...(Object.keys(properties).length > 0 ? { properties } : {}),
			});
			printResult(
				result,
				() => `${result.created ? 'created' : 'updated'}: ${result.contact.publicId}`,
			);
			return;
		}
		case 'growth': {
			const days = consumeFlag(args, '--days');
			const brand = consumeFlag(args, '--brand');
			const result = await client.contacts.growth({
				...(days ? { days: Number(days) } : {}),
				...(brand ? { brand_id: brand } : {}),
			});
			printTable(
				result.daily,
				['date', 'created', 'unsubscribed', 'complained', 'net'],
				result,
			);
			return;
		}
		case 'journey': {
			const id = requireId(args[0]);
			const journey = await client.contacts.getWorkflowRuns(id);
			printTable(
				journey.data.flatMap((run) =>
					run.steps.map((step) => ({
						run: run.id,
						workflow: run.workflow.name,
						run_status: run.exit_reason
							? `${run.status} (${run.exit_reason})`
							: run.status,
						node: step.node_id ?? '',
						type: step.type ?? '',
						step: step.status,
						email: step.email?.id ?? '',
						at: step.started_at,
					})),
				),
				['run', 'workflow', 'run_status', 'node', 'type', 'step', 'email', 'at'],
				journey,
			);
			return;
		}
		case 'export': {
			// Raw CSV straight to stdout so it can be redirected to a file.
			const segment = consumeFlag(args, '--segment');
			const brand = consumeFlag(args, '--brand');
			const csv = await client.contacts.exportCsv({
				...(segment ? { segment_id: segment } : {}),
				...(brand ? { brand_id: brand } : {}),
			});
			process.stdout.write(csv.endsWith('\n') ? csv : `${csv}\n`);
			return;
		}
		case 'import': {
			const path = args.shift();
			if (!path) exitWithError('A CSV file path is required');
			if (!consumeBoolFlag(args, '--i-have-permission')) {
				exitWithError(
					'Pass --i-have-permission to confirm you have permission to email everyone in the file.',
				);
			}
			const mapping: Record<string, ContactImportTarget> = {};
			for (const pair of consumeRepeated(args, '--map')) {
				const at = pair.lastIndexOf('=');
				if (at <= 0) exitWithError(`--map takes "Header=target", got "${pair}"`);
				mapping[pair.slice(0, at)] = pair.slice(at + 1) as ContactImportTarget;
			}
			const createProperties = consumeRepeated(args, '--create-property');
			const topics = consumeRepeated(args, '--topic');
			const preset = consumeFlag(args, '--preset');
			const status = consumeFlag(args, '--status');
			const brand = consumeFlag(args, '--brand');
			const segment = consumeFlag(args, '--segment');
			const update = consumeBoolFlag(args, '--update');
			const wait = consumeBoolFlag(args, '--wait');
			let imp = await client.contacts.createImport({
				file: new Blob([readFileSync(path)], { type: 'text/csv' }),
				file_name: basename(path),
				permission_attested: true,
				mode: update ? 'update' : 'skip',
				...(Object.keys(mapping).length > 0 ? { mapping } : {}),
				...(createProperties.length > 0 ? { create_properties: createProperties } : {}),
				...(preset ? { preset: preset as 'mailchimp' } : {}),
				...(status ? { default_status: status as 'subscribed' } : {}),
				...(brand ? { brand_id: brand } : {}),
				...(segment ? { segment_id: segment } : {}),
				...(topics.length > 0 ? { topic_ids: topics } : {}),
			});
			while (wait && (imp.status === 'queued' || imp.status === 'processing')) {
				await new Promise((r) => setTimeout(r, 2000));
				imp = await client.contacts.getImport(imp.id);
				process.stderr.write(`\r${imp.status}: ${imp.processed_rows} rows read`);
			}
			if (wait) process.stderr.write('\n');
			printResult(
				imp,
				() =>
					`${imp.id} ${imp.status}: ${imp.created} created, ${imp.updated} updated, ${imp.skipped} skipped, ${imp.failed} refused` +
					(imp.has_error_report
						? `\n  refused rows: poststack contacts imports errors ${imp.id}`
						: ''),
			);
			return;
		}
		case 'consent': {
			const records = await client.contacts.getConsent(requireId(args[0]));
			printTable(records, ['source', 'status', 'email', 'obtained_at', 'ip', 'import_id']);
			return;
		}
		case 'export-data': {
			const data = await client.contacts.exportData(requireId(args[0]));
			process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
			return;
		}
		case 'erase': {
			const id = requireId(args[0]);
			args.shift();
			if (!consumeBoolFlag(args, '--yes')) {
				exitWithError(`Erasing ${id} cannot be undone. Run again with --yes to erase it.`);
			}
			const result = await client.contacts.erase(id);
			printResult(
				result,
				() =>
					`erased: ${result.contact_id} (${result.emails_redacted} emails redacted, ${result.consent_records_anonymised} consent records anonymised)`,
			);
			return;
		}
		case 'imports': {
			const action =
				args[0] === 'get' || args[0] === 'errors' || args[0] === 'list'
					? args.shift()
					: 'list';
			if (action === 'get') {
				printDetail(await client.contacts.getImport(requireId(args[0])));
				return;
			}
			if (action === 'errors') {
				const csv = await client.contacts.importErrors(requireId(args[0]));
				process.stdout.write(csv.endsWith('\n') ? csv : `${csv}\n`);
				return;
			}
			const { page, per_page } = consumePaginationFlags(args);
			const result = await client.contacts.listImports({ page, per_page });
			printTable(
				result.data,
				[
					'id',
					'status',
					'file_name',
					'created',
					'updated',
					'skipped',
					'failed',
					'created_at',
				],
				result,
			);
			return;
		}
		default:
			exitWithError(
				`Unknown contacts subcommand: ${sub}. Run \`poststack contacts --help\`.`,
			);
	}
}
