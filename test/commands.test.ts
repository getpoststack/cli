import { afterEach, describe, expect, spyOn, test } from 'bun:test';

import type { PostStack } from '@poststack.dev/sdk';

import { runInboundCommand } from '../src/commands/inbound.ts';
import { runMailboxesCommand } from '../src/commands/mailboxes.ts';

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
		},
		inboundEmails: {
			draftReply: record('inboundEmails.draftReply', { suggested_subject: 'Re: hi' }),
			reply: record('inboundEmails.reply', { id: 'em_1' }),
			forward: record('inboundEmails.forward', { id: 'em_2' }),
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
});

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
