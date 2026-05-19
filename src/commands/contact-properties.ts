import type { PostStack } from '@poststack.dev/sdk';
import type { ContactPropertyType } from '@poststack.dev/sdk';

import {
	consumeBoolFlag,
	consumeFlag,
	consumeHelpFlag,
	exitWithError,
	printCommandHelp,
	printResult,
	printTable,
} from '../output.ts';

const HELP = `
poststack contact-properties <list|create|delete> [options]

  list                                List custom contact properties
  create                              Create a contact property
    --name <name>                     internal key (required)
    --label <label>                   display label (required)
    --type <type>                     text|number|boolean|date|select (required)
    [--option <opt>]...               repeat for each select option
    [--required]                      mark the property as required
  delete <id>                         Delete a contact property
`;

const TYPES: ContactPropertyType[] = ['text', 'number', 'boolean', 'date', 'select'];

function parseId(arg: string | undefined): number {
	if (!arg) exitWithError('Contact property id is required');
	const id = Number(arg);
	if (!Number.isInteger(id)) exitWithError('Contact property id must be an integer');
	return id;
}

/** Consume every `--option <value>` flag (mutating). */
function consumeRepeatedOptions(args: string[]): string[] {
	const out: string[] = [];
	while (true) {
		const v = consumeFlag(args, '--option');
		if (v === undefined) break;
		out.push(v);
	}
	return out;
}

export async function runContactPropertiesCommand(
	args: string[],
	client: PostStack,
): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'list': {
			const result = await client.contactProperties.list();
			printTable(result.properties, ['id', 'name', 'label', 'type', 'required'], result);
			return;
		}
		case 'create': {
			const name = consumeFlag(args, '--name');
			const label = consumeFlag(args, '--label');
			const typeFlag = consumeFlag(args, '--type');
			const required = consumeBoolFlag(args, '--required');
			const options = consumeRepeatedOptions(args);
			if (!name) exitWithError('--name is required');
			if (!label) exitWithError('--label is required');
			if (!typeFlag) exitWithError('--type is required');
			if (!TYPES.includes(typeFlag as ContactPropertyType)) {
				exitWithError(`--type must be one of: ${TYPES.join(', ')}`);
			}
			const property = await client.contactProperties.create({
				name,
				label,
				type: typeFlag as ContactPropertyType,
				...(options.length > 0 ? { options } : {}),
				...(required ? { required: true } : {}),
			});
			printResult(property, () => `created: id=${property.id}`);
			return;
		}
		case 'delete': {
			const id = parseId(args[0]);
			const result = await client.contactProperties.delete(id);
			printResult(result, () => `deleted: ${id}`);
			return;
		}
		default:
			exitWithError(
				`Unknown contact-properties subcommand: ${sub}. Run \`poststack contact-properties --help\`.`,
			);
	}
}
