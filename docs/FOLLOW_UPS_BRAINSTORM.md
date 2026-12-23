# Follow-Up Brainstorm: Highest-Value Next Steps

These are the highest-value follow-ups for the gaps that remain after provider_health wiring.
They are ordered by impact on safe, measurable customer acquisition.

## 1. Health-aware provider selection (high value, medium effort)

- Make `chooseProvider` consult `provider_health` so an unhealthy provider is not selected at enqueue time.
- Today health is checked at delivery time; enqueue still picks the provider. Selection at enqueue is better for reporting.
- Keep the rule: no fallback to bypass blocks; only technical failover.

## 2. Time-windowed bounce and complaint rates (high value, medium effort)

- `provider_health` only stores consecutive failures. A provider with 99 successes and 1 bounce resets to healthy.
- Add a rolling 24-hour bounce/complaint counter (either a new table or a query over `inbound_emails` + `send_queue`).
- Use it for the auto-stop threshold instead of the consecutive counter alone.

## 3. Circuit breaker reset automation (medium value, low effort)

- After a cooldown (for example 1 hour), move `unhealthy` to `degraded` automatically so traffic can retry.
- Record the cooldown in `provider_health.updated_at`.
- Avoid manual reset for transient outages.

## 4. Transactional vs marketing stream separation (high value, medium effort)

- Use separate subdomains and sender identities for transactional (password reset, receipts) and marketing.
- Track stream on `send_queue` (new column) and in provider adapters.
- Protect transactional reputation from marketing bounces.

## 5. Seed inbox placement testing (high value, high effort)

- Add owned Gmail, Outlook, and Yahoo test accounts.
- Automate placement checks (inbox/spam/promotions) and store in `inbox_seed_results`.
- Only report measured rates on owned samples.

## 6. Google Postmaster Tools and Yahoo Sender Hub (medium value, high effort)

- Needs OAuth credentials from the owner.
- Pull domain reputation, spam rate, and authentication results.
- Show in the admin dashboard alongside provider health.

## 7. Cost per provider and per discovery source (medium value, medium effort)

- Add metering columns or a new `provider_costs` table.
- Record cost per send and per discovery run.
- Feed the admin analytics KPIs (cost per acquired customer).

## 8. Phase 8 KPI aggregation and CSV export (high value, medium effort)

- Aggregate discovery, contact verification, campaign funnel, inbox placement, conversion to paid, and cost per source/provider.
- Add CSV export with date, source, and campaign filters.
- Enforce workspace isolation in exports.

## 9. Per-country compliance auto-block (medium value, medium effort)

- Auto-block sends to recipients in regions without a documented legal basis.
- Use the compliance gates doc as the rule source.
- Log the reason in `campaign_messages.exclusion_reason`.

## 10. Suggested reply drafts (medium value, medium effort)

- Generate a draft reply for interested/request_info/meeting_request inbound emails.
- Keep drafts in review mode; never auto-send sensitive or negotiating replies.
- Store drafts linked to the prospect and campaign.

## 11. Timezone-aware follow-up scheduler (medium value, low effort)

- Respect the recipient's working hours and timezone.
- Cap attempts and stop on reply, opt-out, bounce, or complaint.

## 12. Security audit and runbook drills (medium value, low effort)

- Run `npm audit` and document findings.
- Test rollback steps on a staging deployment.
- Rotate secrets on a documented schedule.

## Notes

- Keep the 100/day global limit until the owner approves a change.
- Do not send real campaigns without owner approval.
- Record every gap and required key name in the phase reports; never store secret values.
