import { readFileSync } from 'node:fs';

import type { PostStack } from '@poststack.dev/sdk';
import type { UpdateTemplateInput } from '@poststack.dev/sdk';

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
poststack templates <list|get|create|update|delete|publish|unpublish|duplicate> [options]

  list                          List templates (--page N --limit N)
  get <id>                      Get template by id
  create                        Create a template
    --name <name>               (required)
    --subject <subject>         (required)
    --html <body>               inline HTML
    --html-file <path>          HTML from a file
    --text <body>               plaintext alternative
  update <id> [flags]           Update an existing template
  delete <id>                   Delete template
  publish <id>                  Publish a template (required before use in broadcasts)
  unpublish <id>                Unpublish a template
  duplicate <id>                Duplicate a template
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
			const input: UpdateTemplateInput = {};
			if (name !== undefined) input.name = name;
			if (subject !== undefined) input.subject = subject;
			if (html !== undefined) input.html = html;
			if (text !== undefined) input.text = text;
			if (Object.keys(input).length === 0) {
				exitWithError('Provide at least one of --name, --subject, --html, --text');
			}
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
		default:
			exitWithError(
				`Unknown templates subcommand: ${sub}. Run \`poststack templates --help\`.`,
			);
	}
}
