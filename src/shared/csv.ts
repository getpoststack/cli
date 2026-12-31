// Shared CSV serialization. Two concerns, both handled here so no exporter
// has to remember them:
//
//  1. RFC 4180 quoting — any field containing a comma, double-quote, or
//     newline is wrapped in double-quotes with embedded quotes doubled.
//     Without this a comma in a value shifts every downstream column.
//  2. Formula-injection neutralization (CWE-1236) — a field that begins with
//     = + - @ (or a leading tab/CR that Excel strips to reveal one) is
//     prefixed with a single quote so spreadsheet apps treat it as text
//     instead of evaluating it when a user opens the exported file.
//
// Order matters: neutralize the formula prefix first, then quote, so the
// guarding quote is inside the RFC-4180 quoting when both apply.

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;
const NEEDS_QUOTING_RE = /[",\n\r]/;

export function csvCell(value: string | number | boolean | null | undefined): string {
	let s = value === null || value === undefined ? '' : String(value);
	if (FORMULA_PREFIX_RE.test(s)) {
		s = `'${s}`;
	}
	if (NEEDS_QUOTING_RE.test(s)) {
		s = `"${s.replace(/"/g, '""')}"`;
	}
	return s;
}

export function csvRow(cells: (string | number | boolean | null | undefined)[]): string {
	return cells.map(csvCell).join(',');
}

// ── Parsing ─────────────────────────────────────────────────────────────
// Shared by the mailbox bulk import (schemas/mailbox-csv.ts) and the
// dashboard's contact import, so both read what Excel actually writes.

/**
 * The delimiter of the first line, ignoring anything inside quotes: `,`, or
 * `;` (Excel in Danish/German locales), or a tab (copied out of a sheet).
 */
export function detectCsvDelimiter(text: string): ',' | ';' | '\t' {
	const counts = { ',': 0, ';': 0, '\t': 0 };
	let quoted = false;
	for (const char of text) {
		if (char === '"') quoted = !quoted;
		else if (!quoted && (char === '\n' || char === '\r')) break;
		else if (!quoted && (char === ',' || char === ';' || char === '\t')) counts[char]++;
	}
	if (counts['\t'] > counts[','] && counts['\t'] > counts[';']) return '\t';
	return counts[';'] > counts[','] ? ';' : ',';
}

/**
 * RFC 4180 records, each with the line it starts on: quoted fields may hold
 * the delimiter, doubled quotes and line breaks. Strip a BOM first.
 */
export function parseCsvRecords(
	text: string,
	delimiter: string,
): Array<{ line: number; cells: string[] }> {
	const out: Array<{ line: number; cells: string[] }> = [];
	let cells: string[] = [];
	let cell = '';
	let quoted = false;
	let line = 1;
	let startLine = 1;
	let i = 0;
	const endRecord = () => {
		cells.push(cell);
		out.push({ line: startLine, cells });
		cells = [];
		cell = '';
	};
	while (i < text.length) {
		const char = text[i] as string;
		if (quoted) {
			if (char === '"') {
				if (text[i + 1] === '"') {
					cell += '"';
					i += 2;
					continue;
				}
				quoted = false;
			} else {
				if (char === '\n') line++;
				cell += char;
			}
			i++;
			continue;
		}
		if (char === '"' && cell.trim() === '') {
			cell = '';
			quoted = true;
		} else if (char === delimiter) {
			cells.push(cell);
			cell = '';
		} else if (char === '\r' || char === '\n') {
			if (char === '\r' && text[i + 1] === '\n') i++;
			endRecord();
			line++;
			startLine = line;
		} else {
			cell += char;
		}
		i++;
	}
	if (cell !== '' || cells.length > 0) endRecord();
	return out;
}
