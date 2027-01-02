import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, spyOn, test } from 'bun:test';

import type { PostStack } from '@poststack.dev/sdk';

import { runBroadcastsCommand } from '../src/commands/broadcasts.ts';
import { runContactPropertiesCommand } from '../src/commands/contact-properties.ts';
import { runContactsCommand } from '../src/commands/contacts.ts';
import { runDomainsCommand } from '../src/commands/domains.ts';
import { runTemplatesCommand } from '../src/commands/templates.ts';
import { runInboundCommand } from '../src/commands/inbound.ts';
import { runMailboxesCommand } from '../src/commands/mailboxes.ts';
import { runSegmentsCommand } from '../src/commands/segments.ts';
import { runTagsCommand } from '../src/commands/tags.ts';
import { runAllowanceCommand } from '../src/commands/allowance.ts';
import { runAudienceCommand } from '../src/commands/audience.ts';

type Call = { method: string; args: unknown[] };

/** A PostStack stand-in that records calls instead of making requests. */
function fakeClient(calls: Call[]): PostStack {
	const record =
		(method: string, result: unknown) =>
		async (...args: unknown[]) => {
			calls.push({ method, args });
			return result;
		};
	const fake = {
		mailboxes: {
			create: record('mailboxes.create', { emailAddress: 'hello@example.com' }),
			bulkCreate: async (...args: unknown[]) => {
				calls.push({ method: 'mailboxes.bulkCreate', args });
				const input = args[0] as {
					rows: Array<{ address: string; line?: number }>;
					dryRun: boolean;
				};
				return {
					dryRun: input.dryRun,
					summary: {
						total: input.rows.length,
						created: 0,
						ready: input.rows.length,
						exists: 0,
						failed: 0,
						invitesSent: 0,
					},
					rows: input.rows.map((r, index) => ({
						index,
						line: r.line ?? null,
						address: r.address,
						status: 'ready',
						error: null,
						mailboxId: null,
						aliases: [],
						quotaBytes: null,
						invite: null,
					})),
				};
			},
			resendForwardInvite: record('mailboxes.resendForwardInvite', {
				address: 'ann@home.example',
				status: 'pending',
				invitedAt: null,
			}),
			sendInvite: record('mailboxes.sendInvite', {
				sent: true,
				expiresAt: '2026-12-07T00:00:00Z',
			}),
		},
		domains: {
			update: async (...args: unknown[]) => {
				calls.push({ method: 'domains.update', args });
				const input = args[1] as { webmail_host: string | null };
				const host = input.webmail_host;
				return {
					id: args[0],
					webmailHost: host,
					dnsRecords: host
						? [
								{ purpose: 'webmail', name: host, value: 'webmail.poststack.dev' },
								{
									purpose: 'webmail_www',
									name: `www.${host}`,
									value: 'webmail.poststack.dev',
								},
							]
						: [],
				};
			},
		},
		inboundEmails: {
			draftReply: record('inboundEmails.draftReply', { suggested_subject: 'Re: hi' }),
			reply: record('inboundEmails.reply', { id: 'em_1' }),
			forward: record('inboundEmails.forward', { id: 'em_2' }),
		},
		contacts: {
			addTags: record('contacts.addTags', { contact_id: 'con_1', tags: [] }),
			removeTags: record('contacts.removeTags', { contact_id: 'con_1', tags: [] }),
			bulk: record('contacts.bulk', { status: 'queued', action: 'tag', job_id: '7' }),
			getBulkJob: record('contacts.getBulkJob', {
				id: 'cbj_1',
				action: 'tag',
				status: 'running',
				processed: 1,
				total: 2,
				changed: 1,
				error: null,
			}),
		},
		sendingAllowance: {
			get: record('sendingAllowance.get', { remaining: 2, holds: [] }),
		},
		audienceSettings: {
			update: record('audienceSettings.update', {
				sunset_enabled: true,
				sunset_after_days: 90,
				sunset_min_sends: 5,
			}),
			countExcluded: record('audienceSettings.countExcluded', { count: 3 }),
			restoreExcluded: record('audienceSettings.restoreExcluded', { restored: 3 }),
			previewSunset: record('audienceSettings.previewSunset', {
				count: 0,
				sunset_after_days: 90,
				sunset_min_sends: 3,
				sample: [],
			}),
		},
		segments: {
			create: record('segments.create', { id: 'seg_1' }),
			update: record('segments.update', { id: 'seg_1' }),
		},
	};
	return fake as unknown as PostStack;
}

class ExitCalled extends Error {}

const writes = spyOn(process.stdout, 'write').mockImplementation(() => true);
const errWrites = spyOn(process.stderr, 'write').mockImplementation(() => true);
const exits = spyOn(process, 'exit').mockImplementation(() => {
	throw new ExitCalled();
});

afterEach(() => {
	writes.mockClear();
	errWrites.mockClear();
	exits.mockClear();
	for (const dir of scratchDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const scratchDirs: string[] = [];
/** A temp folder that is removed after the test. */
function scratchDir(): string {
	const dir = mkdtempSync(join(tmpdir(), 'ps-cli-'));
	scratchDirs.push(dir);
	return dir;
}

const mailboxArgs = (domainId: string) => [
	'create',
	'--domain-id',
	domainId,
	'--local-part',
	'hello',
	'--password',
	'a-long-password',
];

describe('mailboxes create --domain-id', () => {
	test('sends a dom_ public id as a string (was rejected as "must be an integer")', async () => {
		const calls: Call[] = [];
		await runMailboxesCommand(mailboxArgs('dom_abc123'), fakeClient(calls));
		expect(calls).toHaveLength(1);
		expect(calls[0]?.args[0]).toMatchObject({ domainId: 'dom_abc123', localPart: 'hello' });
	});

	test('still sends a numeric id as a number', async () => {
		const calls: Call[] = [];
		await runMailboxesCommand(mailboxArgs('12'), fakeClient(calls));
		expect(calls[0]?.args[0]).toMatchObject({ domainId: 12 });
	});

	test('rejects anything else before calling the API', async () => {
		const calls: Call[] = [];
		await expect(
			runMailboxesCommand(mailboxArgs('example.com'), fakeClient(calls)),
		).rejects.toThrow(ExitCalled);
		expect(calls).toHaveLength(0);
	});
});

describe('mailboxes import', () => {
	test('parses the CSV locally and sends rows in batches of 200, keeping line numbers', async () => {
		const dir = scratchDir();
		const lines = ['\uFEFFemail;navn;kvote;adgangskode'];
		for (let i = 0; i < 250; i++) lines.push(`u${i}@acme.dk;"Ann ${i}";5 GB;secret-password`);
		const file = join(dir, 'people.csv');
		writeFileSync(file, lines.join('\r\n'));
		const calls: Call[] = [];
		await runMailboxesCommand(['import', file, '--dry-run'], fakeClient(calls));
		expect(calls.map((c) => c.method)).toEqual([
			'mailboxes.bulkCreate',
			'mailboxes.bulkCreate',
		]);
		const first = calls[0]?.args[0] as {
			rows: Array<Record<string, unknown>>;
			dryRun: boolean;
		};
		expect(first.dryRun).toBe(true);
		expect(first.rows).toHaveLength(200);
		expect(first.rows[0]).toMatchObject({
			line: 2,
			address: 'u0@acme.dk',
			displayName: 'Ann 0',
			quotaBytes: 5 * 1024 ** 3,
			password: 'secret-password',
		});
		expect((calls[1]?.args[0] as { rows: unknown[] }).rows).toHaveLength(50);
	});

	test('a file without an address column stops before calling the API', async () => {
		const file = join(scratchDir(), 'bad.csv');
		writeFileSync(file, 'name,quota\nAnn,5\n');
		const calls: Call[] = [];
		await expect(runMailboxesCommand(['import', file], fakeClient(calls))).rejects.toThrow(
			ExitCalled,
		);
		expect(calls).toHaveLength(0);
	});

	test('forward-resend asks the address again', async () => {
		const calls: Call[] = [];
		await runMailboxesCommand(
			['forward-resend', 'mb_1', '--address', 'ann@home.example'],
			fakeClient(calls),
		);
		expect(calls[0]).toEqual({
			method: 'mailboxes.resendForwardInvite',
			args: ['mb_1', 'ann@home.example'],
		});
	});

	test('invite sends the address', async () => {
		const calls: Call[] = [];
		await runMailboxesCommand(
			['invite', 'mb_1', '--email', 'ann@home.example'],
			fakeClient(calls),
		);
		expect(calls[0]).toEqual({
			method: 'mailboxes.sendInvite',
			args: ['mb_1', 'ann@home.example'],
		});
	});
});

describe('inbound', () => {
	test('draft-reply calls draftReply with the tone', async () => {
		const calls: Call[] = [];
		await runInboundCommand(['draft-reply', '42', '--tone', 'formal'], fakeClient(calls));
		expect(calls).toEqual([
			{ method: 'inboundEmails.draftReply', args: [42, { tone: 'formal' }] },
		]);
	});

	test('draft-reply rejects an unknown tone', async () => {
		const calls: Call[] = [];
		await expect(
			runInboundCommand(['draft-reply', '42', '--tone', 'rude'], fakeClient(calls)),
		).rejects.toThrow(ExitCalled);
		expect(calls).toHaveLength(0);
	});

	test('reply passes --cc and --bcc as address arrays', async () => {
		const calls: Call[] = [];
		await runInboundCommand(
			[
				'reply',
				'42',
				'--from',
				'support@example.com',
				'--text',
				'Thanks',
				'--cc',
				'a@example.com, b@example.com',
				'--bcc',
				'c@example.com',
			],
			fakeClient(calls),
		);
		expect(calls[0]?.args).toEqual([
			42,
			{
				from: 'support@example.com',
				text: 'Thanks',
				cc: ['a@example.com', 'b@example.com'],
				bcc: ['c@example.com'],
			},
		]);
	});

	test('reply without --cc/--bcc sends neither key', async () => {
		const calls: Call[] = [];
		await runInboundCommand(
			['reply', '42', '--from', 'support@example.com', '--text', 'Thanks'],
			fakeClient(calls),
		);
		expect(calls[0]?.args[1]).toEqual({ from: 'support@example.com', text: 'Thanks' });
	});

	test('forward passes --cc and --bcc as address arrays', async () => {
		const calls: Call[] = [];
		await runInboundCommand(
			[
				'forward',
				'42',
				'--from',
				'support@example.com',
				'--to',
				'dev@example.com',
				'--cc',
				'a@example.com, b@example.com',
				'--bcc',
				'c@example.com',
			],
			fakeClient(calls),
		);
		expect(calls).toEqual([
			{
				method: 'inboundEmails.forward',
				args: [
					42,
					{
						from: 'support@example.com',
						to: ['dev@example.com'],
						cc: ['a@example.com', 'b@example.com'],
						bcc: ['c@example.com'],
					},
				],
			},
		]);
	});

	test('forward without --cc/--bcc sends neither key', async () => {
		const calls: Call[] = [];
		await runInboundCommand(
			['forward', '42', '--from', 'support@example.com', '--to', 'dev@example.com'],
			fakeClient(calls),
		);
		expect(calls[0]?.args[1]).toEqual({
			from: 'support@example.com',
			to: ['dev@example.com'],
		});
	});
});

describe('domains update', () => {
	test("--webmail-host sets the domain's own webmail address", async () => {
		const calls: Call[] = [];
		await runDomainsCommand(
			['update', '45', '--webmail-host', 'mail.example.com'],
			fakeClient(calls),
		);
		expect(calls).toEqual([
			{ method: 'domains.update', args: [45, { webmail_host: 'mail.example.com' }] },
		]);
		const printed = writes.mock.calls.map((c) => String(c[0])).join('');
		expect(printed).toContain('CNAME  mail.example.com  ->  webmail.poststack.dev');
		expect(printed).toContain(
			'CNAME  www.mail.example.com  ->  webmail.poststack.dev   (optional, catches people who type www.)',
		);
	});

	test('--clear-webmail-host sends null', async () => {
		const calls: Call[] = [];
		await runDomainsCommand(['update', '45', '--clear-webmail-host'], fakeClient(calls));
		expect(calls[0]?.args).toEqual([45, { webmail_host: null }]);
	});

	test('refuses no change, both flags, or an empty host before calling the API', async () => {
		for (const args of [
			['update', '45'],
			['update', '45', '--webmail-host', 'mail.example.com', '--clear-webmail-host'],
			['update', '45', '--webmail-host', ''],
		]) {
			const calls: Call[] = [];
			await expect(runDomainsCommand(args, fakeClient(calls))).rejects.toThrow(ExitCalled);
			expect(calls).toHaveLength(0);
		}
	});
});

describe('tags', () => {
	test('add sends every remaining argument as a tag', async () => {
		const calls: Call[] = [];
		await runTagsCommand(['add', 'con_1', 'vip', 'tag_abc'], fakeClient(calls));
		expect(calls).toEqual([
			{ method: 'contacts.addTags', args: ['con_1', ['vip', 'tag_abc']] },
		]);
	});

	test('bulk over a segment passes the action, segment and tag', async () => {
		const calls: Call[] = [];
		await runTagsCommand(
			['bulk', '--action', 'tag', '--segment', 'seg_1', '--tag', 'tag_1'],
			fakeClient(calls),
		);
		expect(calls).toEqual([
			{
				method: 'contacts.bulk',
				args: [{ action: 'tag', segment_id: 'seg_1', tag_id: 'tag_1' }],
			},
		]);
	});

	test('bulk --all-matching sends the list filters; bulk-status reads the job', async () => {
		const calls: Call[] = [];
		await runTagsCommand(
			['bulk', '--action', 'tag', '--all-matching', '--search', 'acme', '--tag', 'tag_1'],
			fakeClient(calls),
		);
		await runTagsCommand(['bulk-status', 'cbj_1'], fakeClient(calls));
		expect(calls).toEqual([
			{
				method: 'contacts.bulk',
				args: [{ action: 'tag', filter: { search: 'acme' }, tag_id: 'tag_1' }],
			},
			{ method: 'contacts.getBulkJob', args: ['cbj_1'] },
		]);
	});

	test('bulk with ids splits the comma list', async () => {
		const calls: Call[] = [];
		await runTagsCommand(
			['bulk', '--action', 'untag', '--ids', 'con_1, con_2', '--tag', 'tag_1'],
			fakeClient(calls),
		);
		expect(calls[0]?.args[0]).toEqual({
			action: 'untag',
			ids: ['con_1', 'con_2'],
			tag_id: 'tag_1',
		});
	});
});

describe('audience', () => {
	test('update sends only the given options; none clears the logo', async () => {
		const calls: Call[] = [];
		await runAudienceCommand(
			[
				'update',
				'--brand',
				'brd_1',
				'--sunset',
				'on',
				'--sunset-days',
				'90',
				'--logo',
				'none',
			],
			fakeClient(calls),
		);
		expect(calls).toEqual([
			{
				method: 'audienceSettings.update',
				args: [
					{
						brand_id: 'brd_1',
						logo_url: null,
						sunset_enabled: true,
						sunset_after_days: 90,
					},
				],
			},
		]);
	});

	test('sunset action, excluded count and restore', async () => {
		const calls: Call[] = [];
		await runAudienceCommand(
			['update', '--sunset-action', 'exclude', '--brand', 'brd_1'],
			fakeClient(calls),
		);
		await runAudienceCommand(['sunset-excluded', '--segment', 'seg_1'], fakeClient(calls));
		await runAudienceCommand(
			['sunset-restore', '--contacts', 'con_1,con_2'],
			fakeClient(calls),
		);
		expect(calls).toEqual([
			{
				method: 'audienceSettings.update',
				args: [{ brand_id: 'brd_1', sunset_action: 'exclude' }],
			},
			{ method: 'audienceSettings.countExcluded', args: [{ segment_id: 'seg_1' }] },
			{
				method: 'audienceSettings.restoreExcluded',
				args: [{ contact_ids: ['con_1', 'con_2'] }],
			},
		]);
	});

	test('allowance get passes the brand', async () => {
		const calls: Call[] = [];
		await runAllowanceCommand(['--brand', 'brd_1'], fakeClient(calls));
		await runAllowanceCommand(['get'], fakeClient(calls));
		expect(calls).toEqual([
			{ method: 'sendingAllowance.get', args: [{ brand_id: 'brd_1' }] },
			{ method: 'sendingAllowance.get', args: [undefined] },
		]);
	});

	test('sunset-preview passes the trial thresholds', async () => {
		const calls: Call[] = [];
		await runAudienceCommand(['sunset-preview', '--sunset-min-sends', '3'], fakeClient(calls));
		expect(calls).toEqual([
			{ method: 'audienceSettings.previewSunset', args: [{ sunset_min_sends: 3 }] },
		]);
	});
});

describe('segments rules', () => {
	const rules = {
		operator: 'and',
		conditions: [
			{ field: 'topic', comparator: 'equals', value: 'top_1' },
			{
				operator: 'or',
				conditions: [{ field: 'clickedUrl', comparator: 'contains', value: '/p' }],
			},
		],
	};

	test('create --rules sends the nested tree as given', async () => {
		const calls: Call[] = [];
		await runSegmentsCommand(
			['create', '--name', 'Hot', '--rules', JSON.stringify(rules)],
			fakeClient(calls),
		);
		expect(calls).toEqual([{ method: 'segments.create', args: [{ name: 'Hot', rules }] }]);
	});

	test('update --rules none turns the segment manual', async () => {
		const calls: Call[] = [];
		await runSegmentsCommand(['update', 'seg_1', '--rules', 'none'], fakeClient(calls));
		expect(calls).toEqual([{ method: 'segments.update', args: ['seg_1', { rules: null }] }]);
	});
});

describe('slice-2 parity commands', () => {
	function parityClient(calls: Call[]): PostStack {
		const rec =
			(method: string, result: unknown) =>
			async (...args: unknown[]) => {
				calls.push({ method, args });
				return result;
			};
		return {
			broadcasts: { update: rec('broadcasts.update', { publicId: 'bc_1' }) },
			contactProperties: {
				update: rec('contactProperties.update', { id: 5 }),
				optionUsage: rec('contactProperties.optionUsage', { usage: { pro: 3 } }),
			},
			contacts: { getByEmail: rec('contacts.getByEmail', { id: 'con_1' }) },
			templates: {
				render: rec('templates.render', {
					subject: 'Hi',
					html: '<p>Hi</p>',
					text: null,
					missing_variables: [],
					template_variables: ['name'],
				}),
				getVersion: rec('templates.getVersion', {
					version: 2,
					subject: 'Hi',
					htmlBody: '<p>Hi</p>',
					textBody: null,
					createdAt: '2026-12-01T00:00:00Z',
				}),
				getPresets: rec('templates.getPresets', [
					{ id: 'welcome', name: 'Welcome', subject: 'Hi' },
				]),
				usePreset: rec('templates.usePreset', { id: 'tpl_1' }),
			},
		} as unknown as PostStack;
	}

	test('broadcasts update sends only the flags given', async () => {
		const calls: Call[] = [];
		await runBroadcastsCommand(
			['update', 'bc_1', '--subject', 'New', '--scheduled-at', '2026-12-15T08:00:00Z'],
			parityClient(calls),
		);
		expect(calls).toEqual([
			{
				method: 'broadcasts.update',
				args: ['bc_1', { subject: 'New', scheduled_at: '2026-12-15T08:00:00Z' }],
			},
		]);
	});

	test('contact-properties update and option-usage', async () => {
		const calls: Call[] = [];
		await runContactPropertiesCommand(
			['update', '5', '--label', 'Plan', '--option', 'free', '--option', 'pro', '--optional'],
			parityClient(calls),
		);
		await runContactPropertiesCommand(['option-usage', '5'], parityClient(calls));
		expect(calls).toEqual([
			{
				method: 'contactProperties.update',
				args: [5, { label: 'Plan', options: ['free', 'pro'], required: false }],
			},
			{ method: 'contactProperties.optionUsage', args: [5] },
		]);
	});

	test('contacts get-by-email passes the brand filter', async () => {
		const calls: Call[] = [];
		await runContactsCommand(
			['get-by-email', 'ada@lovelace.io', '--brand', 'brd_1'],
			parityClient(calls),
		);
		expect(calls).toEqual([
			{ method: 'contacts.getByEmail', args: ['ada@lovelace.io', { brand_id: 'brd_1' }] },
		]);
	});

	test('templates render, version, presets and use-preset', async () => {
		const calls: Call[] = [];
		const client = parityClient(calls);
		await runTemplatesCommand(
			['render', 'tpl_1', '--var', 'name=Ada', '--version', 'published'],
			client,
		);
		await runTemplatesCommand(['version', 'tpl_1', '2'], client);
		await runTemplatesCommand(['presets'], client);
		await runTemplatesCommand(['use-preset', 'welcome'], client);
		expect(calls).toEqual([
			{
				method: 'templates.render',
				args: ['tpl_1', { name: 'Ada' }, 'published', undefined],
			},
			{ method: 'templates.getVersion', args: ['tpl_1', 2] },
			{ method: 'templates.getPresets', args: [] },
			{ method: 'templates.usePreset', args: ['welcome'] },
		]);
	});
});
