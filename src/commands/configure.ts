import { createInterface } from 'node:readline';

import type { CliConfig } from '../config.ts';
import { exitWithError, exitWithSuccess } from '../output.ts';

interface ConfigureDeps {
	loadConfig(): CliConfig;
	saveConfig(config: CliConfig): void;
}

/**
 * Interactive `poststack configure`. Prompts for API key and (optionally)
 * base URL, then writes ~/.poststack/config.json with 0600 perms.
 *
 * Non-interactive mode: pass `--api-key sk_live_...` and the prompt is
 * skipped — useful for CI bootstrapping scripts.
 */
export async function runConfigureCommand(args: string[], deps: ConfigureDeps): Promise<void> {
	const flagIndex = args.indexOf('--api-key');
	let apiKey: string | undefined;
	if (flagIndex !== -1) {
		apiKey = args[flagIndex + 1];
	}
	const baseUrlFlagIndex = args.indexOf('--base-url');
	const baseUrl = baseUrlFlagIndex !== -1 ? args[baseUrlFlagIndex + 1] : undefined;

	if (!apiKey) {
		apiKey = await prompt('PostStack API key: ');
	}
	if (!apiKey || !apiKey.startsWith('sk_')) {
		exitWithError(
			'API key must start with "sk_". Get one at https://poststack.dev/dashboard/api-keys',
		);
	}

	const existing = deps.loadConfig();
	const next: { apiKey: string; baseUrl?: string } = { apiKey };
	const resolvedBaseUrl = baseUrl ?? existing.baseUrl;
	if (resolvedBaseUrl) next.baseUrl = resolvedBaseUrl;
	deps.saveConfig(next);

	exitWithSuccess('Saved to ~/.poststack/config.json');
}

function prompt(question: string): Promise<string> {
	return new Promise((resolve) => {
		const rl = createInterface({ input: process.stdin, output: process.stdout });
		// EOF / Ctrl-D / piped-empty stdin fires 'close' with no submitted line —
		// resolve to '' (which fails the sk_ validation) instead of hanging the
		// process forever waiting on a line that will never arrive.
		rl.on('close', () => resolve(''));
		rl.question(question, (answer) => {
			rl.close();
			resolve(answer.trim());
		});
	});
}
