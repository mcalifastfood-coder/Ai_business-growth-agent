# SCALEFLOW Vercel sales site

This folder is a standalone, static marketing website. It is intentionally separate from the Cloudflare Worker application and does not move or duplicate the SaaS backend.

## Vercel project settings

When importing this repository into Vercel:

- **Project name:** `scaleflow`
- **Root Directory:** `vercel-site`
- **Framework Preset:** `Other`
- **Build Command:** leave empty / override disabled
- **Output Directory:** leave empty / default
- **Install Command:** leave empty / default
- **Environment Variables:** none required

Vercel serves `index.html` directly from this directory. No package installation, build step, database, or secret is needed.

## Backend links

Signup, sign-in, account billing, privacy, terms and contact links intentionally point to the existing Cloudflare Worker:

`https://ai-business-growth-agent.mcali-fastfood1.workers.dev`

Keep that backend URL unchanged until a separate backend custom-domain migration is tested and approved.

## Content and claims

The page uses the current product facts from the repository:
- Founding 100: USD 149 one-time for 365 days, no auto-renew, Polar-confirmed activation, first 100 verified companies.
- Monthly Starter / Pro / Agency prices are reference limits; monthly self-serve billing is not enabled.
- AI drafts require human review; sending requires operator enablement and an explicit authorized send action.
- The dashboard illustration is explicitly labeled illustrative and contains no fabricated customer metrics.

## Local preview

Open `index.html` directly in a browser. There are no runtime dependencies.
