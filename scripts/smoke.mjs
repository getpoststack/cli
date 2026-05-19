#!/usr/bin/env node
/**
 * Smoke test for the built CLI bundle.
 *
 * Run as part of `prepublishOnly` to catch the kind of breakage that
 * doesn't show up in `tsc --noEmit` — a busted bin shebang, a runtime
 * import path, a missing `--version` define, etc.
 *
 * Asserts:
 *   - `node dist/cli.js --version` prints `poststack/<x.y.z>` and exits 0
 *   - the version it prints matches the version in package.json
 *   - `node dist/cli.js --help` exits 0 and prints something with COMMANDS
 *   - `node dist/cli.js unknown-cmd` exits 1
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkgPath = join(here, '..', 'package.json');
const distPath = join(here, '..', 'dist', 'cli.js');

const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
const expected = `poststack/${pkg.version}`;

function run(args, expectedExit) {
	const res = spawnSync(process.execPath, [distPath, ...args], { encoding: 'utf-8' });
	if (res.status !== expectedExit) {
		console.error(
			`FAIL: \`node dist/cli.js ${args.join(' ')}\` exited ${res.status}, expected ${expectedExit}`,
		);
		console.error('stdout:', res.stdout);
		console.error('stderr:', res.stderr);
		process.exit(1);
	}
	return res;
}

// --version
const versionRes = run(['--version'], 0);
const versionOut = versionRes.stdout.trim();
if (versionOut !== expected) {
	console.error(`FAIL: --version printed "${versionOut}", expected "${expected}"`);
	process.exit(1);
}

// --help
const helpRes = run(['--help'], 0);
if (!helpRes.stdout.includes('COMMANDS')) {
	console.error('FAIL: --help output missing COMMANDS section');
	console.error('stdout:', helpRes.stdout);
	process.exit(1);
}

// unknown command -> exit 1
run(['this-command-does-not-exist'], 1);

console.log(`smoke OK: ${expected}`);
