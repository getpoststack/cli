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
 */
import { PostStack } from '@poststack.dev/sdk';

import { loadConfig, saveConfig } from './config.ts';
import { runApiKeysCommand } from './commands/api-keys.ts';
import { runConfigureCommand } from './commands/configure.ts';
import { runContactsCommand } from './commands/contacts.ts';
import { runDomainsCommand } from './commands/domains.ts';
import { runSendCommand } from './commands/send.ts';
import { runTemplatesCommand } from './commands/templates.ts';
import { printHelp } from './help.ts';
import { exitWithError } from './output.ts';

interface CommandRunner {
	(args: string[], client: PostStack): Promise<void>;
}

const COMMANDS: Record<string, CommandRunner> = {
	send: runSendCommand,
	domains: runDomainsCommand,
	contacts: runContactsCommand,
	templates: runTemplatesCommand,
	'api-keys': runApiKeysCommand,
};

async function main(): Promise<void> {
	const argv = process.argv.slice(2);
	const command = argv[0];

	if (!command || command === '--help' || command === '-h' || command === 'help') {
		printHelp();
		return;
	}

	if (command === '--version' || command === '-v') {
		// Resolved at build time by bun build via package.json import.
		console.log('poststack/0.1.0');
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

	const config = loadConfig();
	const apiKey = process.env.POSTSTACK_API_KEY ?? config.apiKey;
	if (!apiKey) {
		exitWithError('No API key found. Set POSTSTACK_API_KEY or run `poststack configure`.');
	}
	const baseUrl = process.env.POSTSTACK_BASE_URL ?? config.baseUrl ?? 'https://api.poststack.dev';

	const client = new PostStack(apiKey, { baseUrl });
	await runner(argv.slice(1), client);
}

main().catch((err: unknown) => {
	if (err instanceof Error) {
		exitWithError(err.message);
	} else {
		exitWithError(String(err));
	}
});
