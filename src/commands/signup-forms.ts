import type { PostStack } from '@poststack.dev/sdk';
import type { SignupFormField } from '@poststack.dev/sdk';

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
poststack signup-forms <list|get|create> [options]

  list                                List signup forms (--page N --limit N)
  get <id>                            Get signup form by id (publicId or numeric)
  create --name <name>                Create a signup form
        [--field <name:type:label[:required]>]   (repeatable; type=email|text|select)
        [--segment-id <id>]
        [--topic-id <id>]

  When no --field is given, a single required email field is added.
  Example: --field email:email:Email:required --field name:text:Name
`;

const FIELD_TYPES = ['email', 'text', 'select'] as const;

function requireId(arg: string | undefined): string {
	if (!arg) exitWithError('Signup form id is required');
	return arg;
}

/**
 * Consume every `--field name:type:label[:required]` flag (the API needs at
 * least one field). `required` is opt-in via a trailing `:required` / `:true`.
 * Falls back to a single required email field so `create --name X` still works.
 */
function consumeFields(args: string[]): SignupFormField[] {
	const fields: SignupFormField[] = [];
	let spec: string | undefined;
	while ((spec = consumeFlag(args, '--field')) !== undefined) {
		const [name, type, label, required] = spec.split(':');
		if (!name || !type || !label) {
			exitWithError(`--field must be name:type:label[:required] (got "${spec}")`);
		}
		if (!(FIELD_TYPES as readonly string[]).includes(type)) {
			exitWithError(`--field type must be one of ${FIELD_TYPES.join('|')} (got "${type}")`);
		}
		fields.push({
			name,
			type: type as SignupFormField['type'],
			label,
			required: required === 'required' || required === 'true',
		});
	}
	if (fields.length === 0) {
		fields.push({ name: 'email', type: 'email', label: 'Email', required: true });
	}
	return fields;
}

export async function runSignupFormsCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'list': {
			const { page, per_page } = consumePaginationFlags(args);
			const result = await client.signupForms.list({ page, per_page });
			printTable(
				result.data,
				['id', 'publicId', 'name', 'active', 'submissionCount', 'createdAt'],
				result,
			);
			return;
		}
		case 'get': {
			const form = await client.signupForms.get(requireId(args[0]));
			printDetail(form);
			return;
		}
		case 'create': {
			const name = consumeFlag(args, '--name');
			// segment_id / topic_id are publicIds (`seg_…` / `top_…`).
			const segment_id = consumeFlag(args, '--segment-id');
			const topic_id = consumeFlag(args, '--topic-id');
			const fields = consumeFields(args);
			if (!name) exitWithError('--name is required');
			const form = await client.signupForms.create({
				name,
				fields,
				...(segment_id ? { segment_id } : {}),
				...(topic_id ? { topic_id } : {}),
			});
			printResult(form, () => `created: ${form.publicId}`);
			return;
		}
		default:
			exitWithError(
				`Unknown signup-forms subcommand: ${sub}. Run \`poststack signup-forms --help\`.`,
			);
	}
}
