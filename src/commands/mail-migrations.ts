import { readFileSync } from 'node:fs';

import type { MailMigration, MailMigrationAccountInput, PostStack } from '@poststack.dev/sdk';

import { parseDomainId } from './mailboxes.ts';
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
poststack mail-migrations <list|get|discover|create|add|password|sign-in-link|google-test|google-users|labels|folders|dns-cleanup|start|sync|finish|cancel|delete> [options]

Move a domain's mailboxes here from another provider (one.com, simply.com,
Google Workspace, …) over IMAP. Passwords are read from a file or stdin,
never from the command line.

  list                                List migrations
  get <mig_…>                         A migration and each mailbox's progress
  discover --domain-id <id>           Where the domain's mail is today
  create --domain-id <id>             Create a draft migration
    --imap-host <host>                old provider's IMAP server (default:
                                      what discover finds)
    --imap-port <993|143>             993 (TLS, default) or 143 (STARTTLS)
    --google-workspace                (Gmail) the Workspace admin authorises
                                      PostStack once; nobody signs in
    --labels <keywords|folders>       (Gmail) each message once with its labels
                                      as keywords (default), or a copy per label
  add <mig_…> --file <accounts.csv|->
                                      Add mailboxes: one per line,
                                      address,password[,login]. Each password
                                      is tested at the old provider first.
                                      Microsoft 365: address[,new PostStack
                                      password] — each then signs in with
                                      Microsoft (see sign-in-link). Gmail with
                                      --sign-in: the same, with Google.
  add <mig_…> --file <f> --sign-in    (Gmail) no app passwords: each mailbox
                                      signs in with Google instead
  password <mig_…> <mma_…> --file <f|->
                                      New password at the old provider for a
                                      mailbox that stopped on it
  sign-in-link <mig_…> <mma_…>        Microsoft 365 / Gmail: the link the mailbox's
                                      owner opens to sign in (14 days)
  google-test <mig_…> --admin <addr> [--address <addr>]
                                      (Google Workspace) prove the domain-wide
                                      delegation works before anything is copied
  google-users <mig_…>                (Google Workspace) the users, to pick who
                                      moves; add them with add --file
                                      (address,new PostStack password)
  labels <mig_…> <keywords|folders>   (Gmail, before start) how labels are stored
  folders <mig_…> <mma_…>             One mailbox, folder by folder
  dns-cleanup <mig_…>                 After the MX moved: the old provider's
                                      records left in DNS, checked live
  start <mig_…>                       Create the missing mailboxes (billed)
                                      and start copying
  sync <mig_…>                        Copy new mail now
  finish <mig_…>                      One last copy, then delete the stored
                                      passwords and send the report
  cancel <mig_…>                      Stop now (copied mail stays)
  delete <mig_…>                      Delete the record of an ended migration
`;

function requireId(id: string | undefined, kind = 'mig_…'): string {
	if (!id) exitWithError(`A ${kind} id is required`);
	return id;
}

function readSource(path: string): string {
	return readFileSync(path === '-' ? 0 : path, 'utf-8');
}

/**
 * `address,password[,login]` per line — or, for a mailbox that signs in with
 * Microsoft or Google (`signIn`), `address[,new PostStack password]`. A header line and blank lines are skipped.
 */
export function parseAccountsCsv(text: string, signIn = false): MailMigrationAccountInput[] {
	return text
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line && !/^(e-?mail|address)\b/i.test(line))
		.map((line, i) => {
			const [address = '', sourcePassword = '', sourceUsername = ''] = line
				.split(/\t|;|,/)
				.map((cell) => cell.trim());
			if (signIn) {
				if (!address) exitWithError(`Line ${i + 1}: expected address[,new password]`);
				return { address, ...(sourcePassword ? { mailboxPassword: sourcePassword } : {}) };
			}
			if (!address || !sourcePassword)
				exitWithError(`Line ${i + 1}: expected address,password[,login]`);
			return { address, sourcePassword, ...(sourceUsername ? { sourceUsername } : {}) };
		});
}

function show(m: MailMigration): void {
	printResult(m, () =>
		[
			`${m.id}  ${m.domain.name} from ${m.provider.name} (${m.provider.host})  ${m.status}`,
			`copied ${m.totals.copiedMessages}/${m.totals.sourceMessages} messages, ${m.totals.skippedMessages} left behind, ${m.totals.needsAttention} need you`,
			m.status === 'running'
				? m.mx.pointsHere
					? `MX points here since ${m.mx.cutoverDetectedAt ?? '?'}; collecting until ${m.keepSyncingUntil ?? '?'}`
					: `MX not moved yet: point it at ${m.mx.expected}`
				: '',
			...m.accounts.map(
				(a) =>
					`  ${a.id}  ${a.address.padEnd(32)} ${a.status.padEnd(12)} ${a.copied.messages}/${a.source.messages ?? '?'}${a.lastError ? `  ${a.lastError}` : ''}`,
			),
		]
			.filter(Boolean)
			.join('\n'),
	);
}

export async function runMailMigrationsCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'list': {
			const { migrations } = await client.mailMigrations.list();
			printTable(
				migrations.map((m) => ({
					id: m.id,
					domain: m.domain.name,
					provider: m.provider.name,
					status: m.status,
					mailboxes: m.totals.accounts,
					copied: `${m.totals.copiedMessages}/${m.totals.sourceMessages}`,
				})),
				['id', 'domain', 'provider', 'status', 'mailboxes', 'copied'],
				{ migrations },
			);
			return;
		}
		case 'get': {
			show((await client.mailMigrations.get(requireId(args[0]))).migration);
			return;
		}
		case 'discover': {
			const domain = consumeFlag(args, '--domain-id');
			if (!domain) exitWithError('--domain-id is required');
			printDetail(await client.mailMigrations.discover(parseDomainId(domain)));
			return;
		}
		case 'create': {
			const domain = consumeFlag(args, '--domain-id');
			const host = consumeFlag(args, '--imap-host');
			const portRaw = consumeFlag(args, '--imap-port');
			if (!domain) exitWithError('--domain-id is required');
			if (portRaw && portRaw !== '993' && portRaw !== '143')
				exitWithError('--imap-port must be 993 or 143');
			const port = portRaw === '143' ? 143 : 993;
			const workspace = consumeBoolFlag(args, '--google-workspace');
			const labelsRaw = consumeFlag(args, '--labels');
			if (labelsRaw && labelsRaw !== 'keywords' && labelsRaw !== 'folders')
				exitWithError('--labels must be keywords or folders');
			const labels = labelsRaw as 'keywords' | 'folders' | undefined;
			const { migration } = await client.mailMigrations.create({
				domainId: parseDomainId(domain),
				...(host ? { source: { host, port, secure: port === 993 } } : {}),
				...(workspace ? { googleAccess: 'delegated' as const } : {}),
				...(labels ? { gmailLabels: labels } : {}),
			});
			show(migration);
			return;
		}
		case 'add': {
			const id = requireId(args[0]);
			const file = consumeFlag(args, '--file');
			const googleSignIn = consumeBoolFlag(args, '--sign-in');
			if (!file) exitWithError('--file <accounts.csv|-> is required');
			const { migration } = await client.mailMigrations.get(id);
			if (googleSignIn && migration.provider.signIn !== 'google')
				exitWithError('--sign-in is for Gmail migrations where Google sign-in is on');
			const result = await client.mailMigrations.addAccounts(
				id,
				parseAccountsCsv(
					readSource(file),
					migration.provider.kind === 'microsoft' ||
						googleSignIn ||
						migration.provider.googleAccess === 'delegated',
				),
			);
			printResult(result, () =>
				[
					`added ${result.added.length}: ${result.added.map((a) => a.address).join(', ') || '—'}`,
					...result.rejected.map((r) => `  not added: ${r.address} — ${r.error}`),
				].join('\n'),
			);
			if (result.rejected.length > 0) process.exitCode = 2;
			return;
		}
		case 'password': {
			const id = requireId(args[0]);
			const accountId = requireId(args[1], 'mma_…');
			const file = consumeFlag(args, '--file');
			if (!file) exitWithError('--file <path|-> is required (the password, on its own)');
			const sourcePassword = readSource(file).replace(/\r?\n$/, '');
			show(
				(await client.mailMigrations.updateAccount(id, accountId, { sourcePassword }))
					.migration,
			);
			return;
		}
		case 'sign-in-link': {
			const id = requireId(args[0]);
			const accountId = requireId(args[1], 'mma_…');
			const link = await client.mailMigrations.signInLink(id, accountId);
			printResult(link, () => `${link.url}\n(valid until ${link.expiresAt})`);
			return;
		}
		case 'google-test': {
			const id = requireId(args[0]);
			const admin = consumeFlag(args, '--admin');
			const address = consumeFlag(args, '--address') ?? admin;
			if (!address) exitWithError('--admin <address> is required');
			const { result } = await client.mailMigrations.testGoogleAccess(id, {
				address,
				...(admin ? { adminEmail: admin } : {}),
			});
			const line = (label: string, c: { ok: boolean; error: string | null } | null) =>
				c ? `${c.ok ? 'ok  ' : 'FAIL'}  ${label}${c.error ? ` — ${c.error}` : ''}` : '';
			printResult(result, () =>
				[
					line('reading the mailbox', result.mailbox),
					line('reading its Gmail settings', result.settings),
					line('listing the users', result.directory),
				]
					.filter(Boolean)
					.join('\n'),
			);
			if (!result.ok) process.exitCode = 2;
			return;
		}
		case 'google-users': {
			const { users } = await client.mailMigrations.googleUsers(requireId(args[0]));
			printTable(
				users.map((u) => ({
					email: u.email,
					name: u.name ?? '',
					aliases: u.aliases.join(' '),
					state: u.suspended
						? 'suspended'
						: u.inMigration
							? 'moving'
							: u.mailboxExists
								? 'mailbox here'
								: '',
				})),
				['email', 'name', 'aliases', 'state'],
				{ users },
			);
			return;
		}
		case 'labels': {
			const id = requireId(args[0]);
			const mode = args[1];
			if (mode !== 'keywords' && mode !== 'folders')
				exitWithError('Give keywords or folders');
			show((await client.mailMigrations.update(id, { gmailLabels: mode })).migration);
			return;
		}
		case 'folders': {
			const id = requireId(args[0]);
			const accountId = requireId(args[1], 'mma_…');
			const detail = await client.mailMigrations.getAccount(id, accountId);
			printTable(
				detail.folders.map((f) => ({
					folder: f.sourcePath,
					into: f.targetPath,
					copied: `${f.copiedMessages}/${f.plannedMessages ?? '?'}`,
					skipped: f.skippedMessages,
					done: f.done ? 'yes' : '',
				})),
				['folder', 'into', 'copied', 'skipped', 'done'],
				detail,
			);
			return;
		}
		case 'dns-cleanup': {
			const result = await client.mailMigrations.dnsCleanup(requireId(args[0]));
			printResult(result, () =>
				result.items
					.map(
						(i) =>
							`${i.state.toUpperCase().padEnd(7)} ${i.title}\n        ${i.detail}${i.suggested ? `\n        new ${i.suggested.type} ${i.suggested.name}: ${i.suggested.value}` : ''}`,
					)
					.join('\n'),
			);
			return;
		}
		case 'start':
		case 'sync':
		case 'finish':
		case 'cancel': {
			const id = requireId(args[0]);
			show((await client.mailMigrations[sub](id)).migration);
			return;
		}
		case 'delete': {
			const id = requireId(args[0]);
			const result = await client.mailMigrations.delete(id);
			printResult(result, () => `deleted: ${id}`);
			return;
		}
		default:
			exitWithError(
				`Unknown mail-migrations subcommand: ${sub}. Run \`poststack mail-migrations --help\`.`,
			);
	}
}
