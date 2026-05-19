import type { PostStack } from '@poststack.dev/sdk';
import type { WorkflowTriggerType } from '@poststack.dev/sdk';

import {
	consumeFlag,
	consumeHelpFlag,
	exitWithError,
	printCommandHelp,
	printDetail,
	printResult,
	printTable,
} from '../output.ts';

const HELP = `
poststack workflows <list|get|create|activate> [options]

  list                                List workflows
  get <id>                            Get workflow by id (publicId)
  create                              Create a workflow
    --name <name>                     (required)
    --trigger <type>                  contact.created|contact.subscribed|manual (required)
  activate <id>                       Activate a workflow
`;

const TRIGGERS: WorkflowTriggerType[] = ['contact.created', 'contact.subscribed', 'manual'];

function requireId(arg: string | undefined): string {
	if (!arg) exitWithError('Workflow id is required');
	return arg;
}

export async function runWorkflowsCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'list': {
			const workflows = await client.workflows.list();
			printTable(
				workflows,
				['id', 'publicId', 'name', 'triggerType', 'status', 'createdAt'],
				workflows,
			);
			return;
		}
		case 'get': {
			const workflow = await client.workflows.get(requireId(args[0]));
			printDetail(workflow);
			return;
		}
		case 'create': {
			const name = consumeFlag(args, '--name');
			const triggerFlag = consumeFlag(args, '--trigger');
			if (!name) exitWithError('--name is required');
			if (!triggerFlag) exitWithError('--trigger is required');
			if (!TRIGGERS.includes(triggerFlag as WorkflowTriggerType)) {
				exitWithError(`--trigger must be one of: ${TRIGGERS.join(', ')}`);
			}
			const workflow = await client.workflows.create({
				name,
				trigger_type: triggerFlag as WorkflowTriggerType,
			});
			printResult(workflow, () => `created: ${workflow.publicId}`);
			return;
		}
		case 'activate': {
			const id = requireId(args[0]);
			const workflow = await client.workflows.activate(id);
			printResult(workflow, () => `activated: ${workflow.publicId}`);
			return;
		}
		default:
			exitWithError(
				`Unknown workflows subcommand: ${sub}. Run \`poststack workflows --help\`.`,
			);
	}
}
