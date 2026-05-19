/**
 * CLI version.
 *
 * At build time, `bun build --define __POSTSTACK_VERSION__="\"<x.y.z>\""`
 * replaces the identifier. In `bun run dev` (where there is no build step)
 * we fall back to reading the package.json next to this file at runtime.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

declare const __POSTSTACK_VERSION__: string | undefined;

function readFromPackageJson(): string {
	try {
		// In dev (no bundle), __filename resolves to .../packages/cli/src/version.ts.
		// In the published build (single dist/cli.js) the bundler has already
		// replaced __POSTSTACK_VERSION__, so this branch never runs.
		const here = dirname(fileURLToPath(import.meta.url));
		// Walk up at most 3 levels looking for package.json (src/, dist/, root).
		for (const candidate of [
			join(here, 'package.json'),
			join(here, '..', 'package.json'),
			join(here, '..', '..', 'package.json'),
		]) {
			try {
				const raw = readFileSync(candidate, 'utf-8');
				const pkg = JSON.parse(raw) as { name?: string; version?: string };
				if (pkg.name === '@poststack.dev/cli' && pkg.version) return pkg.version;
			} catch {
				// try next candidate
			}
		}
	} catch {
		// fall through
	}
	return '0.0.0-dev';
}

export const VERSION: string =
	typeof __POSTSTACK_VERSION__ === 'string' && __POSTSTACK_VERSION__.length > 0
		? __POSTSTACK_VERSION__
		: readFromPackageJson();
