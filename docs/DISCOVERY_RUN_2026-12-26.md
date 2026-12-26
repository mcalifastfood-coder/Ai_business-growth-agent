# Discovery run — 2026-12-26 (ScaleFlow)

Source: gosom/google-maps-scraper (free, no API key), fast-mode HTTP.
Queries: marketing/digital/web-design/SEO agencies in NY, London, Austin, Chicago, Manchester.
Local validation: format + MX (Node dns.resolveMx), role-address filter, suppression + existing-email dedup.

Results:
- Unique emails extracted: 282
- After static filter (role/free-domain/domain-match): 99
- Passed MX check: 98
- Imported as prospects (status=new, email_verification_status=valid): 20
- Promoted to send_queue (provider=resend): 20
- Sent: 15
- Bounced: 1 (tinfo@pecanstreetdigital.com)
- Still queued: 4
- Interested replies (all time): 2

No invented numbers or testimonials in messages. Short personal body with one CTA link (app.scaleflow2027.online/offer) + unsubscribe link.
Sending caps: 300/day global, 12/hour per provider. Bounce guard + suppression retained.
Inbound replies: admin inbox endpoint live; receiving domain MX must be configured in Resend dashboard to capture replies.
