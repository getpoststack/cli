import type { PostStack } from '@poststack.dev/sdk';
import type {
	SignupFormDisplayMode,
	SignupFormField,
	SignupFormStyling,
	UpdateSignupFormInput,
} from '@poststack.dev/sdk';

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
poststack signup-forms <list|get|create|update|delete> [options]

  list                                List signup forms (--page N --limit N)
  get <id>                            Get signup form by id (publicId or numeric)
  create --name <name>                Create a signup form
        [--field <name:type:label[:required]>]   (repeatable; type=email|text|select)
        [--segment-id <id>]
        [--topic-id <id>]

        [--display-mode inline|popup|slide_in]
  update <id>                         Update a form; any of:
        [--segment-id <seg_…|none>] [--topic-id <top_…|none>]
        [--tag-id <tag_…>] (repeatable; --tag-id none clears the tags)
        [--display-mode inline|popup|slide_in] [--active true|false]
        [--heading X] [--button-text X] [--logo-url https://…]
        [--primary-color #rrggbb] [--background-color #rrggbb] [--text-color #rrggbb]
  delete <id>                         Delete a form (its embed and hosted page stop working)

  get prints hostedUrl (the form's branded page) and the funnel:
  viewCount → submissionCount → confirmationCount.
  When no --field is given, a single required email field is added.
  Example: --field email:email:Email:required --field name:text:Name
`;

const FIELD_TYPES = ['email', 'text', 'select'] as const;
const DISPLAY_MODES = ['inline', 'popup', 'slide_in'] as const;

const STYLING_FLAGS: [string, keyof SignupFormStyling][] = [
	['--heading', 'heading'],
	['--button-text', 'button_text'],
	['--logo-url', 'logo_url'],
	['--primary-color', 'primary_color'],
	['--background-color', 'background_color'],
	['--text-color', 'text_color'],
];

function consumeDisplayMode(args: string[]): SignupFormDisplayMode | undefined {
	const mode = consumeFlag(args, '--display-mode');
	if (mode === undefined) return undefined;
	if (!(DISPLAY_MODES as readonly string[]).includes(mode)) {
		exitWithError(`--display-mode must be one of ${DISPLAY_MODES.join('|')} (got "${mode}")`);
	}
	return mode as SignupFormDisplayMode;
}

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
				[
					'publicId',
					'name',
					'active',
					'displayMode',
					'viewCount',
					'submissionCount',
					'confirmationCount',
				],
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
			const display_mode = consumeDisplayMode(args);
			const fields = consumeFields(args);
			if (!name) exitWithError('--name is required');
			const form = await client.signupForms.create({
				name,
				fields,
				...(segment_id ? { segment_id } : {}),
				...(topic_id ? { topic_id } : {}),
				...(display_mode ? { display_mode } : {}),
			});
			printResult(form, () => `created: ${form.publicId}  ${form.hostedUrl ?? ''}`);
			return;
		}
		case 'update': {
			const id = requireId(args.shift());
			const input: UpdateSignupFormInput = {};
			const segment = consumeFlag(args, '--segment-id');
			if (segment !== undefined) input.segment_id = segment === 'none' ? null : segment;
			const topic = consumeFlag(args, '--topic-id');
			if (topic !== undefined) input.topic_id = topic === 'none' ? null : topic;
			const tagIds: string[] = [];
			let tag: string | undefined;
			while ((tag = consumeFlag(args, '--tag-id')) !== undefined) tagIds.push(tag);
			if (tagIds.length > 0) input.tag_ids = tagIds.filter((t) => t !== 'none');
			const display_mode = consumeDisplayMode(args);
			if (display_mode) input.display_mode = display_mode;
			const active = consumeFlag(args, '--active');
			if (active !== undefined) input.active = active === 'true';
			const styling: SignupFormStyling = {};
			for (const [flag, key] of STYLING_FLAGS) {
				const value = consumeFlag(args, flag);
				if (value !== undefined) styling[key] = value;
			}
			if (Object.keys(styling).length > 0) {
				// Styling is replaced as a whole: keep the keys not passed.
				const current = await client.signupForms.get(id);
				input.styling = { ...(current.styling ?? {}), ...styling };
			}
			if (Object.keys(input).length === 0) exitWithError('Nothing to update');
			const form = await client.signupForms.update(id, input);
			printResult(form, () => `updated: ${form.publicId}`);
			return;
		}
		case 'delete': {
			const id = requireId(args[0]);
			const result = await client.signupForms.delete(id);
			printResult(result, () => `deleted: ${id}`);
			return;
		}
		default:
			exitWithError(
				`Unknown signup-forms subcommand: ${sub}. Run \`poststack signup-forms --help\`.`,
			);
	}
}
