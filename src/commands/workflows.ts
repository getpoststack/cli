import type { PostStack } from '@poststack.dev/sdk';
import type { WorkflowRecipeId, WorkflowTriggerType } from '@poststack.dev/sdk';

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
poststack workflows <list|get|create|rename|recipes|from-recipe|validate|graph|rotate-secret|activate|pause|delete|trigger|event|stats|runs> [options]

  list                                List workflows
  get <id>                            Get workflow by id (publicId)
  create                              Create a workflow
    --name <name>                     (required)
    --trigger <type>                  contact.created|contact.subscribed|custom|manual|
                                      topic.subscribed|contact.property_changed|
                                      segment.entered|segment.exited|date|email.received (required)
    --config '<json>'                 trigger_config, e.g. '{"watchSegmentId":"seg_…"}'
    --event <name>                    the event a custom trigger listens for (required for custom)
  rename <id> --name <name>           Rename a workflow
  validate <id>                       Check the graph before activating (lists every problem)
  graph <id>                          Print the workflow graph (nodes and edges) as JSON
  rotate-secret <id>                  New signing secret for a webhook-triggered workflow
  recipes                             List ready-made workflows (recipes)
  from-recipe <recipe>                Create a draft workflow from a recipe
    --name <name>                     defaults to the recipe's name
    --brand <brd_…>                   the brand it belongs to
  activate <id>                       Activate a workflow
  pause <id>                          Pause an active workflow
  delete <id>                         Permanently delete a workflow
  trigger <id> --contact <publicId>   Manually run a workflow for a contact
  event <name>                        Post an application event to custom workflows
    --contact <publicId> | --email <address>
    --brand <brd_…|none>              which brand's contact --email means
    --data '<json>'                   the event's data ({{event.*}} in emails, event.* in conditions)
  events post <name> …                same as \`event\`
  stats <id>                          Per-node counts: entered, completed, exited, sends, opens…
  runs <id>                           List runs, newest first
    --status <s>                      running|completed|exited|failed|stopped
    --page <n> --per-page <n>
`;

const TRIGGERS: WorkflowTriggerType[] = [
	'contact.created',
	'contact.subscribed',
	'custom',
	'manual',
	'topic.subscribed',
	'contact.property_changed',
	'segment.entered',
	'segment.exited',
	'date',
	'email.received',
];

function requireId(arg: string | undefined): string {
	if (!arg) exitWithError('Workflow id is required');
	return arg;
}

export async function runWorkflowsCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	let sub = args.shift();
	// `workflows events post <name>` reads like the API path; same as `event`.
	if (sub === 'events' && args[0] === 'post') {
		args.shift();
		sub = 'event';
	}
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
			const eventName = consumeFlag(args, '--event');
			if (!name) exitWithError('--name is required');
			if (!triggerFlag) exitWithError('--trigger is required');
			if (!TRIGGERS.includes(triggerFlag as WorkflowTriggerType)) {
				exitWithError(`--trigger must be one of: ${TRIGGERS.join(', ')}`);
			}
			if (triggerFlag === 'custom' && !eventName) {
				exitWithError('--event <name> is required for a custom trigger');
			}
			const configFlag = consumeFlag(args, '--config');
			let triggerConfig: Record<string, unknown> = {};
			if (configFlag) {
				try {
					const parsed: unknown = JSON.parse(configFlag);
					if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
						throw new Error('not an object');
					}
					triggerConfig = parsed as Record<string, unknown>;
				} catch {
					exitWithError('--config must be a JSON object');
				}
			}
			if (triggerFlag === 'custom' && eventName) triggerConfig.eventName = eventName;
			const workflow = await client.workflows.create({
				name,
				trigger_type: triggerFlag as WorkflowTriggerType,
				...(Object.keys(triggerConfig).length > 0 ? { trigger_config: triggerConfig } : {}),
			});
			printResult(workflow, () => `created: ${workflow.publicId}`);
			return;
		}
		case 'recipes': {
			const recipes = await client.workflows.listRecipes();
			printTable(recipes, ['id', 'name', 'trigger_type', 'steps', 'email_steps'], recipes);
			return;
		}
		case 'from-recipe': {
			const recipe = args.shift();
			if (!recipe) exitWithError('Recipe id is required (see `poststack workflows recipes`)');
			const name = consumeFlag(args, '--name');
			const brand = consumeFlag(args, '--brand');
			const workflow = await client.workflows.createFromRecipe({
				recipe: recipe as WorkflowRecipeId,
				...(name ? { name } : {}),
				...(brand ? { brand_id: brand } : {}),
			});
			printResult(
				workflow,
				() =>
					`created (draft): ${workflow.publicId} — pick a template for each email step, then activate`,
			);
			return;
		}
		case 'activate': {
			const id = requireId(args[0]);
			const workflow = await client.workflows.activate(id);
			printResult(workflow, () => `activated: ${workflow.publicId}`);
			return;
		}
		case 'pause': {
			const id = requireId(args[0]);
			const workflow = await client.workflows.pause(id);
			printResult(workflow, () => `paused: ${workflow.publicId}`);
			return;
		}
		case 'delete': {
			const id = requireId(args[0]);
			const result = await client.workflows.delete(id);
			printResult(result, () => `deleted: ${id}`);
			return;
		}
		case 'trigger': {
			const id = requireId(args[0]);
			const contact = consumeFlag(args, '--contact');
			if (!contact) exitWithError('--contact <publicId> is required');
			const result = await client.workflows.trigger(id, { contact_id: contact });
			printResult(result, () => `triggered workflow ${id} for contact ${contact}`);
			return;
		}
		case 'event': {
			const event = args.shift();
			if (!event) exitWithError('Event name is required');
			const contact = consumeFlag(args, '--contact');
			const email = consumeFlag(args, '--email');
			const brand = consumeFlag(args, '--brand');
			const dataFlag = consumeFlag(args, '--data');
			if (!contact && !email) exitWithError('--contact <publicId> or --email is required');
			let data: Record<string, unknown> | undefined;
			if (dataFlag) {
				try {
					const parsed: unknown = JSON.parse(dataFlag);
					if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
						throw new Error('not an object');
					}
					data = parsed as Record<string, unknown>;
				} catch {
					exitWithError('--data must be a JSON object, e.g. \'{"order_id":"A-1"}\'');
				}
			}
			const result = await client.workflows.postEvent({
				event,
				...(contact ? { contact_id: contact } : {}),
				...(email ? { email } : {}),
				...(brand ? { brand_id: brand } : {}),
				...(data ? { data } : {}),
			});
			printResult(result, () =>
				result.matched > 0
					? `event ${result.event}: enrolled into ${result.matched} workflow(s)`
					: `event ${result.event}: accepted, but no active or paused workflow listens for it`,
			);
			return;
		}
		case 'stats': {
			const stats = await client.workflows.getStats(requireId(args[0]));
			printTable(
				stats.nodes,
				[
					'node_id',
					'type',
					'entered',
					'active',
					'completed',
					'exited',
					'failed',
					'sends',
					'delivered',
					'opens',
					'clicks',
					'unsubscribes',
				],
				stats,
			);
			return;
		}
		case 'rename': {
			const id = requireId(args.shift());
			const name = consumeFlag(args, '--name');
			if (!name) exitWithError('--name is required');
			const workflow = await client.workflows.update(id, { name });
			printResult(workflow, () => `renamed: ${workflow.publicId} → ${workflow.name}`);
			return;
		}
		case 'validate': {
			const result = await client.workflows.validateGraph(requireId(args[0]));
			printResult(result, () =>
				result.valid ? 'valid' : `invalid:\n  ${result.errors.join('\n  ')}`,
			);
			return;
		}
		case 'graph': {
			process.stdout.write(
				`${JSON.stringify(await client.workflows.getGraph(requireId(args[0])), null, 2)}\n`,
			);
			return;
		}
		case 'rotate-secret': {
			const result = await client.workflows.rotateWebhookSecret(requireId(args[0]));
			printResult(result, () => `new signing secret: ${result.signingSecret}`);
			return;
		}
		case 'runs': {
			const id = requireId(args.shift());
			const status = consumeFlag(args, '--status');
			const page = consumeFlag(args, '--page');
			const perPage = consumeFlag(args, '--per-page');
			const STATUSES = ['running', 'completed', 'exited', 'failed', 'stopped'] as const;
			type RunStatus = (typeof STATUSES)[number];
			if (status && !STATUSES.includes(status as RunStatus)) {
				exitWithError(`--status must be one of: ${STATUSES.join(', ')}`);
			}
			const result = await client.workflows.listRuns(id, {
				...(status ? { status: status as RunStatus } : {}),
				...(page ? { page: Number(page) } : {}),
				...(perPage ? { per_page: Number(perPage) } : {}),
			});
			printTable(
				result.data.map((r) => ({
					id: r.id,
					contact: r.contact.email,
					status: r.exit_reason ? `${r.status} (${r.exit_reason})` : r.status,
					node: r.current_node_id ?? '',
					started_at: r.started_at,
				})),
				['id', 'contact', 'status', 'node', 'started_at'],
				result,
			);
			return;
		}
		default:
			exitWithError(
				`Unknown workflows subcommand: ${sub}. Run \`poststack workflows --help\`.`,
			);
	}
}
