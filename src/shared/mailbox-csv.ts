/**
 * Mailboxes from a spreadsheet: one row per person, read from the CSV a
 * customer exports from Excel, Numbers, Google Sheets or an old admin panel.
 *
 * The SAME parser runs in two places: in the dashboard, to preview the file
 * before anything is sent, and in the API (`POST /api/mailboxes/bulk` with
 * `csv`), which is the authority. The preview is a courtesy; every row is
 * checked again on the server against the team's real domains and mailboxes.
 *
 * What it copes with, because that is what real exports contain:
 * - a UTF-8 byte order mark (Excel writes one);
 * - `,` or `;` between fields (Excel in Danish/German locales writes `;`),
 *   or a tab (copied out of a sheet);
 * - quoted fields with the delimiter, doubled quotes and line breaks inside;
 * - header names in English and Danish, any case, with or without spaces;
 * - quotas written as `5`, `5 GB`, `5GB`, `500 MB` or `1 TB`;
 * - aliases separated by spaces, `;`, `|` or `,` inside one quoted field.
 */

import { detectCsvDelimiter, parseCsvRecords } from './csv.ts';

/** Rows one request may carry. A file with more is sent in several requests. */
export const MAILBOX_BULK_MAX_ROWS = 200;
/** Aliases one row may ask for. */
export const MAILBOX_BULK_MAX_ALIASES = 20;
/** Largest CSV the API takes inline (the dashboard sends parsed rows). */
export const MAILBOX_BULK_MAX_CSV_BYTES = 1024 * 1024;

export type MailboxCsvColumn =
	'address' | 'displayName' | 'quota' | 'aliases' | 'password' | 'inviteEmail';

/** Header names each column answers to, normalised (lowercase, letters and digits only). */
const HEADER_ALIASES: Record<MailboxCsvColumn, string[]> = {
	address: [
		'address',
		'email',
		'emailaddress',
		'mail',
		'mailbox',
		'mailboxaddress',
		'username',
		'login',
		'emailadresse',
		'mailadresse',
		'adresse',
		'postkasse',
	],
	displayName: ['name', 'displayname', 'fullname', 'navn', 'visningsnavn', 'fuldtnavn'],
	quota: [
		'quota',
		'quotagb',
		'storage',
		'storagegb',
		'size',
		'sizegb',
		'mailboxsize',
		'kvote',
		'lagerplads',
		'plads',
	],
	aliases: ['aliases', 'alias', 'otheraddresses', 'aliasaddresses', 'aliaser'],
	password: ['password', 'initialpassword', 'temporarypassword', 'adgangskode', 'kodeord'],
	inviteEmail: [
		'invite',
		'inviteemail',
		'inviteto',
		'sendinviteto',
		'invitationemail',
		'personalemail',
		'privateemail',
		'alternateemail',
		'recoveryemail',
		'invitation',
		'invitationtil',
		'privatmail',
		'privatemail',
	],
};

export interface MailboxCsvRow {
	/** 1-based line of the file the row starts on (the header is line 1). */
	line: number;
	address: string;
	displayName?: string;
	/** The quota as written, when it could not be read (reported per row). */
	quotaRaw?: string;
	quotaBytes?: number;
	aliases: string[];
	password?: string;
	inviteEmail?: string;
}

export interface MailboxCsvResult {
	rows: MailboxCsvRow[];
	/** Problems with the file itself (no address column, …). Rows are empty then. */
	errors: string[];
	/** Header cells that matched no column, ignored. */
	ignoredColumns: string[];
	delimiter: ',' | ';' | '\t';
}

function normaliseHeader(cell: string): string {
	return cell
		.toLowerCase()
		.replace(/æ/g, 'ae')
		.replace(/ø/g, 'o')
		.replace(/å/g, 'a')
		.replace(/[^a-z0-9]/g, '');
}

function columnFor(cell: string): MailboxCsvColumn | null {
	const key = normaliseHeader(cell);
	if (!key) return null;
	for (const [column, names] of Object.entries(HEADER_ALIASES) as [
		MailboxCsvColumn,
		string[],
	][]) {
		if (names.includes(key)) return column;
	}
	return null;
}

const UNITS: Record<string, number> = {
	'': 1024 ** 3,
	b: 1,
	kb: 1024,
	mb: 1024 ** 2,
	gb: 1024 ** 3,
	tb: 1024 ** 4,
	g: 1024 ** 3,
	m: 1024 ** 2,
	t: 1024 ** 4,
};

/**
 * A quota cell in bytes. A bare number is gigabytes — nobody types mailbox
 * sizes in bytes into a spreadsheet. `5,5` (a decimal comma) is 5.5.
 */
export function parseMailboxQuota(raw: string): number | null {
	const match = /^\s*(\d+(?:[.,]\d+)?)\s*([kmgt]?b?|[kmgt])\s*$/i.exec(raw);
	if (!match) return null;
	const value = Number((match[1] as string).replace(',', '.'));
	const unit = UNITS[(match[2] ?? '').toLowerCase()];
	if (!Number.isFinite(value) || unit === undefined) return null;
	return Math.round(value * unit);
}

/** An aliases cell as a list: whitespace, `;`, `|` or `,` between them. */
export function splitMailboxAliases(raw: string): string[] {
	return raw
		.split(/[\s;|,]+/)
		.map((a) => a.trim())
		.filter((a) => a.length > 0);
}

export function parseMailboxCsv(input: string): MailboxCsvResult {
	const text = input.replace(/^\uFEFF/, '');
	const delimiter = detectCsvDelimiter(text);
	const all = parseCsvRecords(text, delimiter).filter((r) =>
		r.cells.some((c) => c.trim() !== ''),
	);
	const result: MailboxCsvResult = { rows: [], errors: [], ignoredColumns: [], delimiter };
	const header = all.shift();
	if (!header) {
		result.errors.push('The file is empty.');
		return result;
	}

	const columns = header.cells.map((cell) => columnFor(cell));
	const seen = new Set<MailboxCsvColumn>();
	columns.forEach((column, index) => {
		const name = (header.cells[index] ?? '').trim();
		if (!column) {
			if (name) result.ignoredColumns.push(name);
			return;
		}
		if (seen.has(column)) {
			// Two "email" columns: the first one is the address, the rest are ignored.
			columns[index] = null;
			result.ignoredColumns.push(name);
			return;
		}
		seen.add(column);
	});
	if (!seen.has('address')) {
		result.errors.push(
			'The first line must name the columns, and one of them must be the address (for example "address" or "email").',
		);
		return result;
	}

	for (const record of all) {
		const row: MailboxCsvRow = { line: record.line, address: '', aliases: [] };
		columns.forEach((column, index) => {
			const value = (record.cells[index] ?? '').trim();
			if (!column || value === '') return;
			switch (column) {
				case 'address':
					row.address = value;
					break;
				case 'displayName':
					row.displayName = value;
					break;
				case 'quota': {
					const bytes = parseMailboxQuota(value);
					if (bytes === null) row.quotaRaw = value;
					else row.quotaBytes = bytes;
					break;
				}
				case 'aliases':
					row.aliases = splitMailboxAliases(value);
					break;
				case 'password':
					// Not trimmed: a password may end in a space on purpose.
					row.password = record.cells[index] ?? value;
					break;
				case 'inviteEmail':
					row.inviteEmail = value;
					break;
			}
		});
		result.rows.push(row);
	}
	if (result.rows.length === 0) result.errors.push('The file has a header but no rows.');
	return result;
}
