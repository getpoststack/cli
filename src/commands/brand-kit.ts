import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

import type { PostStack, UpdateBrandKitInput } from '@poststack.dev/sdk';

import {
	consumeBoolFlag,
	consumeFlag,
	consumeHelpFlag,
	exitWithError,
	printCommandHelp,
	printDetail,
	printResult,
	printTable,
} from '../output.ts';

const KIT_HELP = `
poststack brand-kit <get|update|reset> [options]

  get [--brand <brd_…>]         The kit in effect (a brand without its own uses the team's)
  update [--brand <brd_…>] [--logo <ast_…|none>] [--primary <#hex>] [--accent <#hex>]
         [--text <#hex>] [--background <#hex>] [--font <stack>]
         [--address <text|none>] [--footer-file <path>|--footer none]
         [--compliance-footer <auto|off|inherit>]
                                Create or edit a kit; "none" clears a field.
                                --compliance-footer: auto appends an unsubscribe link and
                                the address to marketing mail missing them; off refuses it
  reset [--brand <brd_…>]       Drop a brand's own kit (the team's resets to defaults)
`;

const ASSETS_HELP = `
poststack assets <list|get|upload|delete> [options]

  list [--brand <brd_…|none>] [--limit <n>] [--offset <n>]
                                List images with their public URLs
  get <ast_…>                   Get an image
  upload <path> [--brand <brd_…>]
                                Upload a PNG, JPEG, GIF, WebP or SVG (≤5 MB); re-encoded,
                                metadata removed, ≤1200 px wide, SVG converted to PNG
  delete <ast_…> [--force]      Delete an image (refused while in use unless --force)
`;

function nullable(value: string | undefined): string | null | undefined {
	return value === undefined ? undefined : value === 'none' ? null : value;
}

export async function runBrandKitCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(KIT_HELP);
	const sub = args.shift();
	const brand = consumeFlag(args, '--brand');
	switch (sub) {
		case 'get': {
			printDetail(await client.brandKit.get(brand));
			return;
		}
		case 'update': {
			const footerFile = consumeFlag(args, '--footer-file');
			const footer = nullable(consumeFlag(args, '--footer'));
			const input: UpdateBrandKitInput = {};
			if (brand) input.brand_id = brand;
			const fields: [keyof UpdateBrandKitInput, string][] = [
				['logo_asset_id', '--logo'],
				['primary_color', '--primary'],
				['accent_color', '--accent'],
				['text_color', '--text'],
				['background_color', '--background'],
				['font_family', '--font'],
				['postal_address', '--address'],
			];
			for (const [key, flag] of fields) {
				const value = nullable(consumeFlag(args, flag));
				if (value !== undefined) input[key] = value as never;
			}
			const compliance = consumeFlag(args, '--compliance-footer');
			if (compliance !== undefined) {
				if (!['auto', 'off', 'inherit'].includes(compliance)) {
					exitWithError('--compliance-footer must be auto, off or inherit');
				}
				input.compliance_footer =
					compliance === 'inherit' ? null : (compliance as 'auto' | 'off');
			}
			if (footerFile) input.footer_html = readFileSync(footerFile, 'utf8');
			else if (footer !== undefined) input.footer_html = footer;
			if (Object.keys(input).filter((k) => k !== 'brand_id').length === 0) {
				exitWithError('Nothing to update. See `poststack brand-kit --help`.');
			}
			printDetail(await client.brandKit.update(input));
			return;
		}
		case 'reset': {
			printDetail(await client.brandKit.reset(brand));
			return;
		}
		default:
			exitWithError(`Unknown subcommand: ${sub}. See \`poststack brand-kit --help\`.`);
	}
}

export async function runAssetsCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(ASSETS_HELP);
	const sub = args.shift();
	switch (sub) {
		case 'list': {
			const brand = consumeFlag(args, '--brand');
			const limit = consumeFlag(args, '--limit');
			const offset = consumeFlag(args, '--offset');
			const result = await client.assets.list({
				...(brand ? { brand_id: brand } : {}),
				...(limit ? { limit: Number(limit) } : {}),
				...(offset ? { offset: Number(offset) } : {}),
			});
			printTable(result.assets, ['id', 'filename', 'width', 'height', 'size', 'url'], result);
			return;
		}
		case 'get': {
			const id = args[0];
			if (!id) exitWithError('Usage: poststack assets get <ast_…>');
			printDetail(await client.assets.get(id));
			return;
		}
		case 'upload': {
			const brand = consumeFlag(args, '--brand');
			const path = args[0];
			if (!path) exitWithError('Usage: poststack assets upload <path> [--brand <brd_…>]');
			const asset = await client.assets.upload({
				file: new Blob([readFileSync(path)]),
				file_name: basename(path),
				...(brand ? { brand_id: brand } : {}),
			});
			printResult(asset, () => `Uploaded ${asset.id}: ${asset.url}`);
			return;
		}
		case 'delete': {
			const force = consumeBoolFlag(args, '--force');
			const id = args[0];
			if (!id) exitWithError('Usage: poststack assets delete <ast_…> [--force]');
			const result = await client.assets.delete(id, { force });
			printResult(result, () => `Deleted ${id}`);
			return;
		}
		default:
			exitWithError(`Unknown subcommand: ${sub}. See \`poststack assets --help\`.`);
	}
}
