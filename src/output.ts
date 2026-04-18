/**
 * Tiny output helpers. Kept dependency-free so the CLI bundle stays small.
 *
 * The CLI emits JSON when `--json` is passed and a human-friendly table
 * otherwise. Errors always go to stderr and exit with code 1.
 */

export function exitWithError(message: string): never {
	process.stderr.write(`error: ${message}\n`);
	process.exit(1);
}

export function exitWithSuccess(message?: string): never {
	if (message) process.stdout.write(`${message}\n`);
	process.exit(0);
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
 * array (mutating). Each command checks this flag before printing.
 */
export function consumeJsonFlag(args: string[]): boolean {
	const idx = args.indexOf('--json');
	if (idx === -1) return false;
	args.splice(idx, 1);
	return true;
}

export function consumeFlag(args: string[], flag: string): string | undefined {
	const idx = args.indexOf(flag);
	if (idx === -1) return undefined;
	const value = args[idx + 1];
	args.splice(idx, 2);
	return value;
}
