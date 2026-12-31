import type { PostStack, UpdateAudienceSettingsInput } from '@poststack.dev/sdk';

import {
	consumeFlag,
	consumeHelpFlag,
	exitWithError,
	printCommandHelp,
	printDetail,
	printResult,
} from '../output.ts';

const HELP = `
poststack audience <settings|update|sunset-preview|sunset-excluded|sunset-restore> [options]

  settings [--brand <brd_…|none>]
                                Show an audience's page branding and sunset policy
  update [--brand <brd_…|none>] [--logo <https url|none>] [--color <#rrggbb|none>]
         [--sunset on|off] [--sunset-days <30-1095>] [--sunset-min-sends <1-100>]
         [--sunset-action exclude|unsubscribe] [--unsubscribe-scope all|marketing]
                                Change only the options given (unsubscribe scope is
                                team-wide: omit --brand; marketing = receipts still arrive)
  sunset-preview [--brand <brd_…|none>] [--sunset-days <n>] [--sunset-min-sends <n>]
                                Dry run: who the sunset policy would act on now
  sunset-excluded [--brand <brd_…|none>] [--segment <seg_…>]
                                How many contacts a sunset exclude holds back from broadcasts
  sunset-restore [--brand <brd_…|none>] [--contacts <con_…,con_…>]
                                Bring excluded contacts back to broadcasts (all, or these)
`;

function intFlag(args: string[], flag: string): number | undefined {
	const raw = consumeFlag(args, flag);
	if (raw === undefined) return undefined;
	const value = Number(raw);
	if (!Number.isInteger(value)) exitWithError(`${flag} must be a whole number`);
	return value;
}

export async function runAudienceCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	const brand = consumeFlag(args, '--brand');
	const brandInput = brand ? { brand_id: brand } : {};
	switch (sub) {
		case 'settings': {
			printDetail(await client.audienceSettings.get(brandInput));
			return;
		}
		case 'update': {
			const logo = consumeFlag(args, '--logo');
			const color = consumeFlag(args, '--color');
			const sunset = consumeFlag(args, '--sunset');
			const days = intFlag(args, '--sunset-days');
			const minSends = intFlag(args, '--sunset-min-sends');
			const action = consumeFlag(args, '--sunset-action');
			const scope = consumeFlag(args, '--unsubscribe-scope');
			if (scope !== undefined && scope !== 'all' && scope !== 'marketing') {
				exitWithError('--unsubscribe-scope must be all or marketing');
			}
			if (sunset !== undefined && sunset !== 'on' && sunset !== 'off') {
				exitWithError('--sunset must be on or off');
			}
			if (action !== undefined && action !== 'exclude' && action !== 'unsubscribe') {
				exitWithError('--sunset-action must be exclude or unsubscribe');
			}
			const input: UpdateAudienceSettingsInput = {
				...brandInput,
				...(logo !== undefined ? { logo_url: logo === 'none' ? null : logo } : {}),
				...(color !== undefined ? { primary_color: color === 'none' ? null : color } : {}),
				...(sunset !== undefined ? { sunset_enabled: sunset === 'on' } : {}),
				...(days !== undefined ? { sunset_after_days: days } : {}),
				...(minSends !== undefined ? { sunset_min_sends: minSends } : {}),
				...(action !== undefined ? { sunset_action: action } : {}),
				...(scope !== undefined ? { unsubscribe_scope: scope } : {}),
			};
			const result = await client.audienceSettings.update(input);
			printResult(
				result,
				() =>
					`saved: sunset ${result.sunset_enabled ? 'on' : 'off'} (${result.sunset_action}, ${result.sunset_after_days} days, ≥${result.sunset_min_sends} sends)`,
			);
			return;
		}
		case 'sunset-preview': {
			const days = intFlag(args, '--sunset-days');
			const minSends = intFlag(args, '--sunset-min-sends');
			const result = await client.audienceSettings.previewSunset({
				...brandInput,
				...(days !== undefined ? { sunset_after_days: days } : {}),
				...(minSends !== undefined ? { sunset_min_sends: minSends } : {}),
			});
			printResult(result, () =>
				[
					`${result.count} contact(s) would be sunset (${result.sunset_after_days} days, ≥${result.sunset_min_sends} sends)`,
					...result.sample.map(
						(s) =>
							`  ${s.id}  ${s.email}  last engaged: ${s.last_engaged_at ?? 'never'}`,
					),
				].join('\n'),
			);
			return;
		}
		case 'sunset-excluded': {
			const segment = consumeFlag(args, '--segment');
			const result = await client.audienceSettings.countExcluded({
				...brandInput,
				...(segment ? { segment_id: segment } : {}),
			});
			printResult(result, () => `${result.count} contact(s) excluded from broadcasts`);
			return;
		}
		case 'sunset-restore': {
			const ids = consumeFlag(args, '--contacts');
			const result = await client.audienceSettings.restoreExcluded({
				...brandInput,
				...(ids
					? {
							contact_ids: ids
								.split(',')
								.map((s) => s.trim())
								.filter(Boolean),
						}
					: {}),
			});
			printResult(result, () => `restored: ${result.restored} contact(s)`);
			return;
		}
		default:
			exitWithError(`Unknown subcommand: ${sub ?? ''}`);
	}
}
