#!/usr/bin/env node
/**
 * PostStack CLI entry point.
 *
 * Distribution model: published to npm as `@poststack.dev/cli` with a `bin`
 * field exposing the `poststack` command. Built with `bun build` to a single
 * ESM file in `dist/cli.js` so it runs cleanly under both Node 20+ and Bun.
 *
 * The CLI is intentionally dependency-minimal. We do not pull in commander or
 * yargs because the command surface is small enough to dispatch by hand and
 * keeping the bundle tiny matters for `npx poststack ...` usage.
 *
 * Exit codes:
 *   0  success
 *   1  user input or configuration error
 *   2  API error (PostStackError surfaced from the SDK)
 */
import { PostStack } from '@poststack.dev/sdk';

import { runApiKeysCommand } from './commands/api-keys.ts';
import { runBroadcastsCommand } from './commands/broadcasts.ts';
import { runConfigureCommand } from './commands/configure.ts';
import { runContactPropertiesCommand } from './commands/contact-properties.ts';
import { runContactsCommand } from './commands/contacts.ts';
import { runDomainsCommand } from './commands/domains.ts';
import { runEmailValidationsCommand } from './commands/email-validations.ts';
import { runEmailsCommand } from './commands/emails.ts';
import { runInboundCommand } from './commands/inbound.ts';
import { runMailboxesCommand } from './commands/mailboxes.ts';
import { runSegmentsCommand } from './commands/segments.ts';
import { runSignupFormsCommand } from './commands/signup-forms.ts';
import { runSubscriptionTopicsCommand } from './commands/subscription-topics.ts';
import { runSuppressionsCommand } from './commands/suppressions.ts';
import { runTemplatesCommand } from './commands/templates.ts';
import { runWebhooksCommand } from './commands/webhooks.ts';
import { runWorkflowsCommand } from './commands/workflows.ts';
import { getApiKey, getBaseUrl, loadConfig, saveConfig } from './config.ts';
import { printHelp } from './help.ts';
import { consumeJsonFlag, exitWithCaughtError, exitWithError, setJsonMode } from './output.ts';
import { VERSION } from './version.ts';

interface CommandRunner {
	(args: string[], client: PostStack): Promise<void>;
}

const COMMANDS: Record<string, CommandRunner> = {
	emails: runEmailsCommand,
	domains: runDomainsCommand,
	contacts: runContactsCommand,
	'contact-properties': runContactPropertiesCommand,
	templates: runTemplatesCommand,
	broadcasts: runBroadcastsCommand,
	webhooks: runWebhooksCommand,
	suppressions: runSuppressionsCommand,
	'api-keys': runApiKeysCommand,
	mailboxes: runMailboxesCommand,
	inbound: runInboundCommand,
	segments: runSegmentsCommand,
	'subscription-topics': runSubscriptionTopicsCommand,
	'signup-forms': runSignupFormsCommand,
	'email-validations': runEmailValidationsCommand,
	workflows: runWorkflowsCommand,
	// Back-compat alias for `emails send` shipped in 0.1.x.
	send: async (args, client) => runEmailsCommand(['send', ...args], client),
};

async function main(): Promise<void> {
	const argv = process.argv.slice(2);

	// Parse --json once, globally. setJsonMode lets every helper respect it
	// without each subcommand having to consume the flag manually. We splice
	// it out so subcommands don't see it.
	setJsonMode(consumeJsonFlag(argv));

	const command = argv[0];

	if (!command || command === '--help' || command === '-h' || command === 'help') {
		printHelp();
		return;
	}

	if (command === '--version' || command === '-v') {
		process.stdout.write(`poststack/${VERSION}\n`);
		return;
	}

	// `configure` runs without an SDK client because its job is to set up the
	// API key in the first place.
	if (command === 'configure') {
		await runConfigureCommand(argv.slice(1), { loadConfig, saveConfig });
		return;
	}

	const runner = COMMANDS[command];
	if (!runner) {
		exitWithError(`Unknown command: ${command}\nRun \`poststack help\` for usage.`);
	}

	const subArgs = argv.slice(1);

	// Per-command help is allowed without an API key — we forward to the
	// runner with a stub client so the command can print its HELP block
	// before the runner ever touches the network. Each runner checks
	// `--help`/`-h` first.
	const isHelp = subArgs.some((a) => a === '--help' || a === '-h') || subArgs.length === 0;
	if (isHelp) {
		// Pass a never-touched stub so TypeScript stays happy. The command
		// short-circuits on the help flag before reading from it.
		await runner(subArgs, undefined as unknown as PostStack);
		return;
	}

	const apiKey = getApiKey();
	if (!apiKey) {
		exitWithError('No API key found. Set POSTSTACK_API_KEY or run `poststack configure`.');
	}
	const baseUrl = getBaseUrl();

	const client = new PostStack(apiKey, { baseUrl });
	await runner(subArgs, client);
}

main().catch(exitWithCaughtError);
