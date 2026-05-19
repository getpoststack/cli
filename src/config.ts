/**
 * CLI configuration storage.
 *
 * The CLI persists API key + base URL to `~/.poststack/config.json` so the
 * user only has to run `poststack configure` once. Environment variables
 * always take precedence so CI workflows can inject credentials without
 * touching disk.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export interface CliConfig {
	apiKey?: string;
	baseUrl?: string;
}

function configPath(): string {
	return join(homedir(), '.poststack', 'config.json');
}

export function loadConfig(): CliConfig {
	const path = configPath();
	if (!existsSync(path)) return {};
	try {
		const raw = readFileSync(path, 'utf-8');
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed === 'object' && parsed !== null) {
			return parsed as CliConfig;
		}
		return {};
	} catch {
		return {};
	}
}

export function saveConfig(config: CliConfig): void {
	const path = configPath();
	const dir = dirname(path);
	if (!existsSync(dir)) {
		mkdirSync(dir, { recursive: true, mode: 0o700 });
	}
	writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
}

/**
 * Resolve the active API key. Environment wins over the on-disk config so
 * CI flows can override without rewriting the file.
 */
export function getApiKey(): string | undefined {
	const env = process.env.POSTSTACK_API_KEY;
	if (env && env.length > 0) return env;
	return loadConfig().apiKey;
}

/**
 * Resolve the active base URL with the same env-wins precedence.
 */
export function getBaseUrl(): string {
	return process.env.POSTSTACK_BASE_URL ?? loadConfig().baseUrl ?? 'https://api.poststack.dev';
}
