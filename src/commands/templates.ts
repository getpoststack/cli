import { readFileSync } from 'node:fs';

import type { PostStack } from '@poststack.dev/sdk';
import type { UpdateTemplateInput } from '@poststack.dev/sdk';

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
poststack templates <list|get|create|update|delete|publish|unpublish|duplicate|render|versions|version|restore|test|starters|use-starter|presets|use-preset> [options]

  list                          List templates (--page N --limit N)
  get <id>                      Get template by id
  create                        Create a template
    --name <name>               (required)
    --subject <subject>         (required)
    --html <body>               inline HTML
    --html-file <path>          HTML from a file
    --text <body>               plaintext alternative
  update <id> [flags]           Update a template (a published one goes live as a new version)
    --draft                     save a draft only; sends keep the published version
    --if-version <N>            refuse if the template is no longer version N
    --publish                   publish even if the template is not published yet
  delete <id>                   Delete template
  publish <id>                  Publish the draft as a new version (what sends use)
  unpublish <id>                Unpublish a template
  duplicate <id>                Duplicate a template
  render <id>                   Render as a send would, without sending
    --var <key=value>...        a variable (repeat)
    --version <draft|published|N>
    --contact <con_…>           merge as this contact
  versions <id>                 List published versions (newest first)
  version <id> <version>        Show one stored version with its content
  restore <id> <version>        Copy a version into the draft (publish to make it live)
  test <id>                     Send a [Test] copy of the draft (counts toward quota)
    --to <a,b,...>              1–5 addresses (required)
    --from <address>            sender on a verified domain (required)
    --contact <con_…>           merge as this contact (of the template's brand)
  starters                      List visual starters (styled by the brand kit)
  use-starter <starter-id>      Create a template from a starter
    --brand <brd_…>             brand whose kit styles it
    --name <name>               template name (default: the starter's)
  presets                       List the built-in HTML presets
  use-preset <preset-id>        Create a draft template from a preset
`;

function requireId(arg: string | undefined): string {
	if (!arg) exitWithError('Template id is required');
	return arg;
}

function readHtml(args: string[]): string | undefined {
	const inline = consumeFlag(args, '--html');
	const file = consumeFlag(args, '--html-file');
	if (file) {
		try {
			return readFileSync(file, 'utf-8');
		} catch (err: unknown) {
			exitWithError(
				`Could not read --html-file: ${err instanceof Error ? err.message : String(err)}`,
			);
		}
	}
	return inline;
}

export async function runTemplatesCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'list': {
			const { page, per_page } = consumePaginationFlags(args);
			const result = await client.templates.list({ page, per_page });
			printTable(result.data, ['id', 'name', 'subject', 'published', 'version'], result);
			return;
		}
		case 'get': {
			const template = await client.templates.get(requireId(args[0]));
			printDetail(template);
			return;
		}
		case 'create': {
			const name = consumeFlag(args, '--name');
			const subject = consumeFlag(args, '--subject');
			const html = readHtml(args);
			const text = consumeFlag(args, '--text');
			if (!name) exitWithError('--name is required');
			if (!subject) exitWithError('--subject is required');
			if (!html) exitWithError('Provide --html or --html-file');
			const template = await client.templates.create({
				name,
				subject,
				html,
				...(text ? { text } : {}),
			});
			printResult(template, () => `created: ${template.id}`);
			return;
		}
		case 'update': {
			const id = requireId(args[0]);
			args.shift();
			const name = consumeFlag(args, '--name');
			const subject = consumeFlag(args, '--subject');
			const html = readHtml(args);
			const text = consumeFlag(args, '--text');
			const publish = consumeBoolFlag(args, '--publish');
			const draft = consumeBoolFlag(args, '--draft');
			const ifVersion = consumeFlag(args, '--if-version');
			if (publish && draft) exitWithError('Use --publish or --draft, not both');
			const input: UpdateTemplateInput = {};
			if (name !== undefined) input.name = name;
			if (subject !== undefined) input.subject = subject;
			if (html !== undefined) input.html = html;
			if (text !== undefined) input.text = text;
			if (Object.keys(input).length === 0 && !publish) {
				exitWithError(
					'Provide at least one of --name, --subject, --html, --text, --publish',
				);
			}
			if (ifVersion !== undefined) {
				const expected = Number(ifVersion);
				if (!Number.isInteger(expected) || expected < 1)
					exitWithError('--if-version must be a version number');
				input.if_version = expected;
			}
			if (publish) input.publish = true;
			if (draft) input.publish = false;
			const template = await client.templates.update(id, input);
			printResult(template, () => `updated: ${template.id}`);
			return;
		}
		case 'delete': {
			const id = requireId(args[0]);
			const result = await client.templates.delete(id);
			printResult(result, () => `deleted: ${id}`);
			return;
		}
		case 'publish': {
			const id = requireId(args[0]);
			const template = await client.templates.publish(id);
			printResult(template, () => `published: ${id}`);
			return;
		}
		case 'unpublish': {
			const id = requireId(args[0]);
			const template = await client.templates.unpublish(id);
			printResult(template, () => `unpublished: ${id}`);
			return;
		}
		case 'duplicate': {
			const id = requireId(args[0]);
			const template = await client.templates.duplicate(id);
			printResult(template, () => `duplicated ${id} → ${template.publicId}`);
			return;
		}
		case 'render': {
			const id = requireId(args[0]);
			args.shift();
			const variables: Record<string, string> = {};
			for (
				let v = consumeFlag(args, '--var');
				v !== undefined;
				v = consumeFlag(args, '--var')
			) {
				const eq = v.indexOf('=');
				if (eq < 1) exitWithError('--var takes key=value');
				variables[v.slice(0, eq)] = v.slice(eq + 1);
			}
			const versionFlag = consumeFlag(args, '--version');
			const contact = consumeFlag(args, '--contact');
			let version: 'draft' | 'published' | number | undefined;
			if (versionFlag === 'draft' || versionFlag === 'published') version = versionFlag;
			else if (versionFlag !== undefined) {
				version = Number(versionFlag);
				if (!Number.isInteger(version) || version < 1) {
					exitWithError('--version must be draft, published or a version number');
				}
			}
			const result = await client.templates.render(
				id,
				Object.keys(variables).length > 0 ? variables : undefined,
				version,
				contact,
			);
			printResult(result, () =>
				[
					`subject: ${result.subject}`,
					result.missing_variables.length > 0
						? `missing variables: ${result.missing_variables.join(', ')}`
						: 'missing variables: none',
					'',
					result.text ?? result.html ?? '',
				].join('\n'),
			);
			return;
		}
		case 'version': {
			const id = requireId(args[0]);
			const version = Number(args[1]);
			if (!Number.isInteger(version) || version < 1) {
				exitWithError(
					'Version number is required: poststack templates version <id> <version>',
				);
			}
			const result = await client.templates.getVersion(id, version);
			printResult(result, () =>
				[
					`v${result.version}  ${result.createdAt}`,
					`subject: ${result.subject ?? ''}`,
					'',
					result.htmlBody ?? result.textBody ?? '',
				].join('\n'),
			);
			return;
		}
		case 'presets': {
			const presets = await client.templates.getPresets();
			printTable(presets, ['id', 'name', 'subject'], presets);
			return;
		}
		case 'use-preset': {
			const presetId = args[0];
			if (!presetId)
				exitWithError('Preset id is required (see `poststack templates presets`)');
			const template = await client.templates.usePreset(presetId);
			printResult(template, () => `created: ${template.id}`);
			return;
		}
		case 'versions': {
			const id = requireId(args[0]);
			const result = await client.templates.listVersions(id);
			printTable(result.data, ['version', 'subject', 'live', 'createdAt'], result);
			return;
		}
		case 'restore': {
			const id = requireId(args[0]);
			const version = Number(args[1]);
			if (!Number.isInteger(version) || version < 1) {
				exitWithError(
					'Version number is required: poststack templates restore <id> <version>',
				);
			}
			const template = await client.templates.restoreVersion(id, version);
			printResult(
				template,
				() =>
					`restored v${String(version)} into the draft of ${id} (publish to make it live)`,
			);
			return;
		}
		case 'test': {
			const id = requireId(args[0]);
			args.shift();
			const to = consumeFlag(args, '--to');
			const from = consumeFlag(args, '--from');
			const contact = consumeFlag(args, '--contact');
			if (!to) exitWithError('--to is required');
			if (!from) exitWithError('--from is required');
			const recipients = to
				.split(',')
				.map((a) => a.trim())
				.filter(Boolean);
			if (recipients.length > 5) exitWithError('--to takes at most 5 addresses');
			const result = await client.templates.sendTest(id, {
				to: recipients,
				from,
				...(contact ? { contact_id: contact } : {}),
			});
			printResult(result, () =>
				[
					`sent: ${result.sent.join(', ') || '(none)'}`,
					...result.failed.map((f) => `failed: ${f.email} (${f.error})`),
				].join('\n'),
			);
			return;
		}
		case 'starters': {
			const starters = await client.templates.listStarters();
			printTable(starters, ['id', 'name', 'category', 'description']);
			return;
		}
		case 'use-starter': {
			const starterId = args.shift();
			if (!starterId)
				exitWithError('Starter id is required (see `poststack templates starters`)');
			const brand = consumeFlag(args, '--brand');
			const name = consumeFlag(args, '--name');
			const template = await client.templates.useStarter(starterId, {
				...(brand ? { brand_id: brand } : {}),
				...(name ? { name } : {}),
			});
			printResult(template, () => `created: ${template.publicId} (from ${starterId})`);
			return;
		}
		default:
			exitWithError(
				`Unknown templates subcommand: ${sub}. Run \`poststack templates --help\`.`,
			);
	}
}
