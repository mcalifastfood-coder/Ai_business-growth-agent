# SCALEFLOW auth.md

## Service and intended audience

SCALEFLOW is a web-based B2B business-growth workspace for prospect research, lead qualification, campaign drafting, conversation management, and follow-up coordination.

This document is intended for AI agents and software that need to understand the account-access model before guiding a person to SCALEFLOW. It does not grant an agent access to an account or to customer data.

## Discovery and API documentation

- API catalog: https://www.scaleflow2027.online/.well-known/api-catalog
- OpenAPI 3.1 description: https://www.scaleflow2027.online/openapi.json
- Human-readable API reference: https://www.scaleflow2027.online/api-reference.html
- Public service health: https://app.scaleflow2027.online/api/health

The OpenAPI description documents only the public health endpoint. It is not a description of the protected workspace API.

## Account registration and sign-in

- Create an account through the first-party registration page: https://app.scaleflow2027.online/signup
- Sign in through the first-party sign-in page: https://app.scaleflow2027.online/login
- Account registration uses an email address and password.
- Email verification is part of the account activation flow.

## Supported authentication methods

SCALEFLOW currently supports interactive, first-party web authentication for human users. Authenticated browser sessions are managed by the application.

SCALEFLOW does not currently publish an OAuth 2.0 or OpenID Connect authorization server for third-party agents, does not offer a documented machine-to-machine bearer-token flow, and does not publish agent registration or credential-issuance endpoints.

The public health endpoint is not an authentication endpoint and does not grant access to workspace data.

## Credential handling

- Users should enter passwords only into the official SCALEFLOW pages linked above.
- An AI agent must not ask a user to paste a SCALEFLOW password, session cookie, reset token, or verification token into a chat or third-party service.
- Do not send account passwords to API endpoints or attempt to automate browser login on a user's behalf.
- Do not assume that an interactive browser session or its cookies can be reused as an agent API credential.
- Until SCALEFLOW publishes a supported agent authentication flow and scopes, agents should direct users to the official website and must not attempt programmatic access to protected workspace APIs.

## Public machine-readable status

The only API endpoint currently documented for unauthenticated machine access is:

- GET or HEAD https://app.scaleflow2027.online/api/health

It returns service-health and integration-configuration status only. It is not an account, prospect, campaign, or workspace API.

## Agent authentication metadata

No `agent_auth` registration block is published because SCALEFLOW does not currently provide a supported agent-specific authentication or registration protocol. OAuth Protected Resource Metadata and Authorization Server Metadata are therefore not published.
