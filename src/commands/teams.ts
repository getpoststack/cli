import type { PostStack } from '@poststack.dev/sdk';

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

const HELP = `
poststack teams <list|create|delete|clients|billing|set-contact|pay-link|pay-links|revoke-pay-link|move-planned|set-price|pending|invite|move-domain> [options]

  list                                Teams you can act on (own + client teams)
  create <name>                       Create a client team managed by your team
    --agency <teamId>                 the managing agency (default: current team)
    --pending-days <n>                days before payment; sending stops after (14)
    --contact-email <email>           billing contact (also --contact-name,
                                      --contact-company, --contact-vat)
  delete <teamId>                     Delete an EMPTY team (no domains, mailboxes,
                                      keys or payments)
  clients [--agency <teamId>]         Client teams: status, price, renewal
  billing <teamId>                    Billing status of one team
  set-contact <teamId>                --email, --name, --company, --vat
  pay-link <teamId>                   Create a pay link (prints the URL once)
    --plan <starter|pro|scale>        (required)
    --fixed <amount>                  fixed price per interval excl. VAT, e.g. 980
    --currency <dkk|eur>              default dkk for a fixed price
    --interval <month|year>           default year for a fixed price
    --days <n>                        valid for n days (default 30)
    --email <da|en>                   also email it to the billing contact
    --description <text>              what the client pays for (page, email,
                                      invoice line)
    --domains <a.dk,b.dk>             planned domains: listed on the page now,
                                      moved into the team later
    --move-on-payment                 move the planned domains once paid
  pay-links <teamId>                  List pay links
  revoke-pay-link <teamId> <pl_…>     Revoke an unpaid pay link
  move-planned <teamId> <pl_…>        Move the link's planned domains in; dry run,
                                      add --apply to move
  set-price <teamId>                  From the next renewal: --usage, or
                                      --fixed <amount> [--currency] [--interval]
                                      [--description <text>]
  pending <teamId> <days>             Pending-payment window from now (0 ends it)
  invite <teamId> <email>             --role <admin|member>
  move-domain <domain> <toTeamId>     Dry run; add --apply to move

  Any command can act on a client team with the global --team <id>.
`;

function teamIdArg(value: string | undefined): number {
	const n = Number(value);
	if (!Number.isInteger(n) || n <= 0) exitWithError('A numeric team id is required');
	return n;
}

/** "980" or "980.50" (major units) → minor units. */
function amountArg(value: string): number {
	const n = Math.round(Number(value.replace(',', '.')) * 100);
	if (!Number.isFinite(n) || n < 100) exitWithError('--fixed must be an amount like 980');
	return n;
}

function oneOf<T extends string>(
	value: string | undefined,
	allowed: readonly T[],
	flag: string,
): T | undefined {
	if (value === undefined) return undefined;
	if (!(allowed as readonly string[]).includes(value)) {
		exitWithError(`${flag} must be one of ${allowed.join(', ')}`);
	}
	return value as T;
}

export async function runTeamsCommand(args: string[], client: PostStack): Promise<void> {
	if (consumeHelpFlag(args) || args.length === 0) printCommandHelp(HELP);
	const sub = args.shift();
	switch (sub) {
		case 'list': {
			printTable(await client.agency.listTeams(), ['id', 'name', 'role', 'viaAgency']);
			return;
		}
		case 'create': {
			const agency = consumeFlag(args, '--agency');
			const pending = consumeFlag(args, '--pending-days');
			const email = consumeFlag(args, '--contact-email');
			const name = consumeFlag(args, '--contact-name');
			const company = consumeFlag(args, '--contact-company');
			const vat = consumeFlag(args, '--contact-vat');
			const teamName = args.join(' ').trim();
			if (!teamName) exitWithError('A team name is required');
			const res = await client.agency.createClientTeam({
				name: teamName,
				...(agency !== undefined ? { agencyTeamId: teamIdArg(agency) } : {}),
				...(pending !== undefined ? { pendingPaymentDays: Number(pending) } : {}),
				...(email || name || company || vat
					? {
							billingContact: {
								...(email ? { email } : {}),
								...(name ? { name } : {}),
								...(company ? { company } : {}),
								...(vat ? { vat } : {}),
							},
						}
					: {}),
			});
			printResult(
				res,
				() =>
					`Created ${res.team.name} (#${String(res.team.id)}), managed by ${res.team.managedBy.name} (#${String(res.team.managedBy.id)}), pending payment until ${res.billing?.pendingPaymentUntil ?? '—'}`,
			);
			return;
		}
		case 'delete': {
			const res = await client.agency.deleteTeam(teamIdArg(args[0]));
			printResult(res, () => `Deleted ${res.deleted.name} (#${String(res.deleted.id)})`);
			return;
		}
		case 'clients': {
			const agency = consumeFlag(args, '--agency');
			const clients = await client.agency.listClients(
				agency !== undefined ? teamIdArg(agency) : undefined,
			);
			printTable(clients, [
				'teamId',
				'teamName',
				'status',
				'plan',
				'priceMode',
				'fixedAmountCents',
				'currency',
				'interval',
				'renewsAt',
				'pendingPaymentUntil',
				'sendingBlocked',
				'excessCents',
			]);
			return;
		}
		case 'billing': {
			printDetail(await client.agency.getBillingStatus(teamIdArg(args[0])));
			return;
		}
		case 'set-contact': {
			const id = teamIdArg(args.shift());
			const email = consumeFlag(args, '--email');
			const name = consumeFlag(args, '--name');
			const company = consumeFlag(args, '--company');
			const vat = consumeFlag(args, '--vat');
			printDetail(
				await client.agency.setBillingContact(id, {
					...(email !== undefined ? { email } : {}),
					...(name !== undefined ? { name } : {}),
					...(company !== undefined ? { company } : {}),
					...(vat !== undefined ? { vat } : {}),
				}),
			);
			return;
		}
		case 'pay-link': {
			const id = teamIdArg(args.shift());
			const plan = oneOf(
				consumeFlag(args, '--plan'),
				['starter', 'pro', 'scale'] as const,
				'--plan',
			);
			if (!plan) exitWithError('--plan is required');
			const fixed = consumeFlag(args, '--fixed');
			const currency = oneOf(
				consumeFlag(args, '--currency'),
				['dkk', 'eur'] as const,
				'--currency',
			);
			const interval = oneOf(
				consumeFlag(args, '--interval'),
				['month', 'year'] as const,
				'--interval',
			);
			const days = consumeFlag(args, '--days');
			const sendEmail = oneOf(consumeFlag(args, '--email'), ['da', 'en'] as const, '--email');
			const description = consumeFlag(args, '--description');
			const domains = consumeFlag(args, '--domains')
				?.split(',')
				.map((d) => d.trim())
				.filter(Boolean);
			const moveOnPayment = consumeBoolFlag(args, '--move-on-payment');
			const res = await client.agency.createPayLink(id, {
				plan,
				priceMode: fixed !== undefined ? 'fixed' : 'usage',
				...(fixed !== undefined ? { fixedAmount: amountArg(fixed) } : {}),
				...(currency ? { currency } : {}),
				...(interval ? { interval } : {}),
				...(days !== undefined ? { expiresInDays: Number(days) } : {}),
				...(sendEmail ? { sendEmail } : {}),
				...(description ? { description } : {}),
				...(domains?.length ? { plannedDomains: domains } : {}),
				...(moveOnPayment ? { moveDomainsOnPayment: true } : {}),
			});
			printResult(
				res,
				() =>
					`${res.url}\n(expires ${res.payLink.expiresAt}${res.emailed ? ', emailed' : ''})`,
			);
			return;
		}
		case 'pay-links': {
			printTable(await client.agency.listPayLinks(teamIdArg(args[0])), [
				'id',
				'plan',
				'priceMode',
				'fixedAmount',
				'currency',
				'interval',
				'expiresAt',
				'paidAt',
				'revokedAt',
				'plannedDomains',
				'description',
			]);
			return;
		}
		case 'move-planned': {
			const apply = consumeBoolFlag(args, '--apply');
			const id = teamIdArg(args[0]);
			if (!args[1]) exitWithError('A pay link id (pl_…) is required');
			const res = await client.agency.movePlannedDomains(id, args[1], { dryRun: !apply });
			printResult(res, () =>
				[
					...res.moves.flatMap((m) => [
						`${res.dryRun ? 'Dry run: ' : ''}${m.domain} → ${m.toTeamName} (#${String(m.toTeamId)})`,
						...m.warnings.map((w) => `  ! ${w}`),
						...m.blockers.map((b) => `  ✗ ${b}`),
					]),
					...res.errors.map((e) => `✗ ${e.domain}: ${e.error}`),
					res.moves.length === 0 && res.errors.length === 0
						? 'Every planned domain is already in the team.'
						: res.dryRun
							? 'Nothing written — add --apply to move.'
							: 'Moved. Billing re-synced on both teams.',
				].join('\n'),
			);
			return;
		}
		case 'revoke-pay-link': {
			const id = teamIdArg(args[0]);
			if (!args[1]) exitWithError('A pay link id (pl_…) is required');
			printDetail(await client.agency.revokePayLink(id, args[1]));
			return;
		}
		case 'set-price': {
			const id = teamIdArg(args.shift());
			const usage = consumeBoolFlag(args, '--usage');
			const fixed = consumeFlag(args, '--fixed');
			const currency = oneOf(
				consumeFlag(args, '--currency'),
				['dkk', 'eur'] as const,
				'--currency',
			);
			const interval = oneOf(
				consumeFlag(args, '--interval'),
				['month', 'year'] as const,
				'--interval',
			);
			const description = consumeFlag(args, '--description');
			if (usage === (fixed !== undefined))
				exitWithError('Pass either --usage or --fixed <amount>');
			const res = await client.agency.setClientPrice(id, {
				priceMode: usage ? 'usage' : 'fixed',
				...(fixed !== undefined ? { fixedAmount: amountArg(fixed) } : {}),
				...(currency ? { currency } : {}),
				...(interval ? { interval } : {}),
				...(description !== undefined ? { description } : {}),
			});
			printResult(
				res,
				() => `New price ${res.mode} from ${res.appliesFrom ?? 'the next renewal'}`,
			);
			return;
		}
		case 'pending': {
			const id = teamIdArg(args[0]);
			const days = Number(args[1]);
			if (!Number.isInteger(days) || days < 0) exitWithError('days must be 0 or more');
			printDetail(await client.agency.setPendingPayment(id, days));
			return;
		}
		case 'invite': {
			const id = teamIdArg(args.shift());
			const role = oneOf(consumeFlag(args, '--role'), ['admin', 'member'] as const, '--role');
			if (!args[0]) exitWithError('An email address is required');
			printDetail(
				await client.agency.inviteMember(id, { email: args[0], ...(role ? { role } : {}) }),
			);
			return;
		}
		case 'move-domain': {
			const apply = consumeBoolFlag(args, '--apply');
			if (!args[0]) exitWithError('A domain name is required');
			const move = await client.agency.moveDomain({
				domain: args[0],
				toTeamId: teamIdArg(args[1]),
				dryRun: !apply,
			});
			printResult(move, () =>
				[
					`${move.dryRun ? 'Dry run: ' : ''}${move.domain} → ${move.toTeamName} (#${String(move.toTeamId)})`,
					...move.counts.map((c) => `  ${String(c.rows).padStart(7)}  ${c.label}`),
					...move.warnings.map((w) => `  ! ${w}`),
					...move.blockers.map((b) => `  ✗ ${b}`),
					move.moved
						? 'Moved. Billing re-synced on both teams.'
						: 'Nothing written — add --apply to move.',
				].join('\n'),
			);
			return;
		}
		default:
			exitWithError(`Unknown teams subcommand: ${sub ?? ''}`);
	}
}
