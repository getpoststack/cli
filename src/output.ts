/**
 * Tiny output helpers. Kept dependency-free so the CLI bundle stays small.
 *
 * The CLI emits JSON when `--json` is passed (parsed once in cli.ts and
 * stashed via setJsonMode so every helper can respect it) and a
 * human-friendly table otherwise. Errors always go to stderr.
 *
 * Exit codes:
 *   0  success
 *   1  user input / config error (exitWithError plain message)
 *   2  API error (PostStackError surfaced from the SDK)
 */
import { PostStackError } from '@poststack.dev/sdk';

let jsonMode = false;

export function setJsonMode(value: boolean): void {
	jsonMode = value;
}

export function isJsonMode(): boolean {
	return jsonMode;
}

export function exitWithError(message: string, exitCode = 1): never {
	if (jsonMode) {
		process.stderr.write(`${JSON.stringify({ error: message })}\n`);
	} else {
		process.stderr.write(`error: ${message}\n`);
	}
	process.exit(exitCode);
}

/**
 * Render an unknown caught error and exit. PostStackError gets code 2 and
 * the [statusCode] prefix in human mode, or a structured object in JSON
 * mode. Anything else exits 1 as a plain runtime error.
 */
export function exitWithCaughtError(err: unknown): never {
	if (err instanceof PostStackError) {
		if (jsonMode) {
			const payload: Record<string, unknown> = {
				error: err.message,
				statusCode: err.statusCode,
			};
			if (err.code) payload.code = err.code;
			process.stderr.write(`${JSON.stringify(payload)}\n`);
		} else {
			process.stderr.write(`error: [${err.statusCode}] ${err.message}\n`);
		}
		process.exit(2);
	}
	const message = err instanceof Error ? err.message : String(err);
	exitWithError(message);
}

export function exitWithSuccess(message?: string): never {
	if (message) process.stdout.write(`${message}\n`);
	process.exit(0);
}

/**
 * Print a result. In JSON mode, prints the data object as pretty JSON.
 * In human mode, runs `humanize` and prints whatever it returns.
 */
export function printResult(data: unknown, humanize: () => string): void {
	if (jsonMode) {
		process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
	} else {
		process.stdout.write(`${humanize()}\n`);
	}
}

/**
 * Print a key/value block for a single resource. Falls through to JSON
 * mode automatically.
 */
export function printDetail(data: unknown, fields?: string[]): void {
	if (jsonMode) {
		process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
		return;
	}
	if (data === null || typeof data !== 'object') {
		process.stdout.write(`${String(data)}\n`);
		return;
	}
	const obj = data as Record<string, unknown>;
	const keys = fields ?? Object.keys(obj);
	const width = Math.max(...keys.map((k) => k.length));
	const lines = keys.map((key) => `${key.padEnd(width)}  ${formatValue(obj[key])}`);
	process.stdout.write(`${lines.join('\n')}\n`);
}

/**
 * Print a table. JSON mode bypasses the renderer and dumps the raw data.
 */
export function printTable(rows: unknown[], columns: string[], fullData: unknown = rows): void {
	if (jsonMode) {
		process.stdout.write(`${JSON.stringify(fullData, null, 2)}\n`);
		return;
	}
	process.stdout.write(`${renderTable(rows as Record<string, unknown>[], columns)}\n`);
}

/**
 * Renders an array of objects as a simple aligned text table. We avoid
 * Unicode box-drawing characters because they break in Windows cmd.exe.
 */
export function renderTable(rows: Record<string, unknown>[], columns: string[]): string {
	if (rows.length === 0) return '(no results)';

	const widths = columns.map((col) => {
		const headerLen = col.length;
		const maxValue = Math.max(...rows.map((r) => formatValue(r[col]).length));
		return Math.max(headerLen, maxValue);
	});

	const lines: string[] = [];
	lines.push(columns.map((col, i) => col.padEnd(widths[i] ?? 0)).join('  '));
	lines.push(widths.map((w) => '-'.repeat(w)).join('  '));
	for (const row of rows) {
		lines.push(
			columns.map((col, i) => formatValue(row[col]).padEnd(widths[i] ?? 0)).join('  '),
		);
	}
	return lines.join('\n');
}

function formatValue(value: unknown): string {
	if (value === null || value === undefined) return '';
	if (typeof value === 'string') return value;
	if (typeof value === 'number' || typeof value === 'boolean') return String(value);
	if (value instanceof Date) return value.toISOString();
	return JSON.stringify(value);
}

/**
 * Returns true if `--json` is present in the args, and removes it from the
 * array (mutating). Use this when a subcommand needs to know locally; the
 * global flag is also handled in cli.ts.
 */
export function consumeJsonFlag(args: string[]): boolean {
	const idx = args.indexOf('--json');
	if (idx === -1) return false;
	args.splice(idx, 1);
	return true;
}

/**
 * Returns true if `--help` or `-h` is present in args, and removes it.
 */
export function consumeHelpFlag(args: string[]): boolean {
	const helpIdx = args.findIndex((a) => a === '--help' || a === '-h');
	if (helpIdx === -1) return false;
	args.splice(helpIdx, 1);
	return true;
}

export function consumeFlag(args: string[], flag: string): string | undefined {
	const idx = args.indexOf(flag);
	if (idx === -1) return undefined;
	const value = args[idx + 1];
	args.splice(idx, 2);
	return value;
}

/**
 * Consume a boolean flag (presence-only, no value). Returns true if found.
 */
export function consumeBoolFlag(args: string[], flag: string): boolean {
	const idx = args.indexOf(flag);
	if (idx === -1) return false;
	args.splice(idx, 1);
	return true;
}

/**
 * Parse `--page N` and `--limit N` from args (mutating). Defaults to
 * page=1, per_page=50. Validates that values are positive integers.
 */
export function consumePaginationFlags(args: string[]): { page: number; per_page: number } {
	const pageStr = consumeFlag(args, '--page');
	const limitStr = consumeFlag(args, '--limit');
	const page = pageStr ? Number(pageStr) : 1;
	const per_page = limitStr ? Number(limitStr) : 50;
	if (!Number.isInteger(page) || page < 1) {
		exitWithError('--page must be a positive integer');
	}
	if (!Number.isInteger(per_page) || per_page < 1) {
		exitWithError('--limit must be a positive integer');
	}
	return { page, per_page };
}

/**
 * Print a per-command help block and exit 0.
 */
export function printCommandHelp(help: string): never {
	process.stdout.write(`${help.trim()}\n`);
	process.exit(0);
}
