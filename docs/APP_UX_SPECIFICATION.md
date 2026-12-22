# Application UX and dashboard specification

Status: design specification only. The customer application routes described here are not implemented or publicly enabled.

## Product navigation

Authenticated workspace navigation:
- Overview
- Prospects
- Campaigns
- Inbox
- Tasks
- Reports
- Integrations
- Usage & billing
- Workspace settings

Platform administration must use a separate privileged surface and authorization policy. Hiding a menu item is not authorization.

## 1. Overview

Purpose: give a customer a truthful, actionable view of their sales pipeline.

Summary metrics:
- Prospects added during the selected period
- Prospects requiring review
- Draft campaigns awaiting approval
- Replies received
- Follow-up tasks due
- Plan usage against the current limit

Every metric must be computed from rows owned by the authenticated workspace. Empty states should explain how to start and must not fabricate sample performance.

Primary actions:
- Add prospects
- Create a campaign draft
- Review follow-up tasks

## 2. Prospects

Table columns:
- Company / contact
- Website and business category
- Source and collected date
- Evidence / need summary
- Status
- Last activity

Required behavior:
- Search, filter, sort, pagination, and export are tenant-scoped.
- Show the source for each prospect and distinguish verified facts from AI inferences.
- Provide correction, suppression, and deletion controls.
- Prevent duplicate imports within the same workspace where feasible.
- Do not expose private personal contact details unless collection and use are lawful and documented.

## 3. Prospect detail

Sections:
- Company profile and source evidence
- Potential business needs, each labelled as observed or inferred
- Notes and activity history
- Related tasks and campaigns

All child records must be checked against the parent prospect's workspace ownership on the server.

## 4. Campaign builder

Steps:
1. Choose a saved prospect segment.
2. Select a permitted outreach purpose and channel.
3. Generate message drafts using only available, relevant evidence.
4. Review recipients, content, sender identity, and compliance checks.
5. Save draft or request explicit approval to send.

Safety defaults:
- Draft-only by default.
- No automatic send after AI generation.
- Suppression and unsubscribe checks run immediately before sending.
- Display recipient count and estimated usage before confirmation.
- Record who approved and when.
- Pause campaign on high bounce/complaint signals.

## 5. Inbox and follow-ups

- Show replies associated with the workspace's campaigns.
- Provide status labels and manual assignment.
- Create follow-up tasks with due date and owner.
- Never send an automated reply without explicit customer configuration and approval.
- Store provider message identifiers safely; never expose OAuth tokens.

## 6. Reports

- Date range and campaign filters.
- Prospects added, drafts approved, messages sent, replies, positive replies, unsubscribes, bounces.
- Explain metric definitions and attribution limitations.
- Do not label opens as proof of human engagement; privacy protections and mail clients can distort open tracking.

## 7. Usage and billing

- Show current plan, cycle dates, usage, and remaining quota.
- Explain what counts toward each quota.
- Billing state must be read from server-reconciled provider events.
- Include cancellation and support paths.
- Never grant paid access based only on a client-side success redirect.

## 8. Design and accessibility

- Responsive layout prioritizing mobile usability.
- Clear page titles, keyboard navigation, visible focus, semantic labels, and sufficient contrast.
- Tables need mobile alternatives or horizontal scrolling with preserved headers.
- All forms need validation messages that identify the field and how to fix it.
- Loading, empty, error, and success states must be explicit.
- Avoid dark-pattern billing controls or misleading performance claims.

## 9. API and data contract requirements

- Browser requests never choose their own user_id.
- Server middleware resolves workspace identity from a validated session.
- Every list, count, detail, mutation, export, and background job is scoped to that identity.
- Validate input shape, size, and allowed state transitions.
- Use idempotency for imports, sends, and webhook processing.
- Log actor, action, resource, and outcome without logging credentials or message secrets.

## Build order

1. Review and approve authentication and session design.
2. Add isolated UI shell with non-sensitive static placeholders and route tests.
3. Implement server-side identity middleware and cross-tenant negative tests.
4. Implement prospects and workspace settings.
5. Implement draft-only campaign workflow.
6. Add inbox/tasks and reporting.
7. Add billing sandbox and verified webhooks.
8. Enable production features only after security, compliance, and rollback reviews.

## Explicit non-goals for the current branch

- No live email sending.
- No scraping or bulk messaging; manual review required before any message is sent.
- No AI provider calls or paid usage.
- No payment collection.
- No production database mutation or deployment.
