# CareerForge invited demo on Render

This optional service serves React and Express from a single HTTPS origin.
The existing Netlify deployment remains the standalone public analyzer.
Use synthetic credentials and anonymized test content. The password list is
still the demo list. Do not enable unrestricted registration.

## Local check

From the repository root, build the client and server, then run
`node scripts/render.mjs --check` from the server directory. Check mode uses
synthetic values in its own process. It does not start the server or verify
Atlas, email delivery, cookies or API quotas.

## Private configuration

1. Use a separate database named `careerforge_pilot` on your existing Atlas
   cluster. Create an application user with readWrite on this database alone.
   Use a fresh pilot database to avoid mixing demo and existing user data.
2. In Render, create a **Free** Node web service from the repository root on
   main. Leave Root Directory empty. Use the default TCP health check initially.
   Keep the Netlify site unchanged. Do not add payment information.
3. Set the build command to
   `npm --prefix client ci --include=dev && npm --prefix client run build && npm --prefix server ci --include=dev && npm --prefix server run build`.
   Use `cd server && node scripts/render.mjs` as the start command.
4. Set these runtime variables using Render's private environment settings.
   Never put secrets in a VITE variable, repository file, chat or screenshot.

| Variable | Value |
|---|---|
| NODE_ENV | production |
| NODE_VERSION | 22.23.2 to match the tested local runtime if available |
| CAREERFORGE_PILOT | invited |
| CAREERFORGE_INVITED_EMAILS | One trusted email address initially, up to ten comma-separated |
| SESSION_SECRET | Fresh 32 random bytes encoded as exactly 64 hexadecimal characters |
| MONGODB_URI | Atlas SRV URI with the path /careerforge_pilot before any query string |
| BREVO_API_KEY | Restricted HTTPS API key |
| BREVO_SENDER_EMAIL | Exact active sender address |
| CAREERFORGE_GEMINI_KEY | Optional. Leave unset until connecting a free-tier-only project |

Render supplies PORT and RENDER_EXTERNAL_URL. The launcher derives CORS_ORIGIN
and the verification link from that address. Do not set CAREERFORGE_DEV_EMAIL
or CAREERFORGE_DEV_RECIPIENT. Never use demoAuth.ts on Render.

5. Check the service's outbound IPs in Render. Atlas and Brevo may block
   unfamiliar traffic. Review the smallest necessary source ranges before
   authorizing them. Free hosting can use shared addresses. Do not enable
   unrestricted network access or disable IP protection. Retry deployment
   after authorizing the service if its first connection failed.
6. Test /api/health and /login on the assigned HTTPS address. Use an invited
   mailbox you control to register. Verify the actual message arrives and
   returns to /verify-email on the Render hostname. Never share the link.
   Test password creation, sign-in, refresh, saving and deleting a synthetic
   report and signing out. Check the session cookie is Secure and HttpOnly.
   A non-invited signup should return the same generic response without mail.
7. The proxy configuration assumes Render is the only trusted ingress hop.
   Check client IP handling and rate limits before expanding access. Avoid
   placing another proxy in front of this service without reviewing this.
   The free service can sleep. Mail delivery is best effort and in-flight
   sends can be lost on restart. A working sender lookup does not prove
   delivery. Do not use personal resumes with the free AI test flow.

## Limits

This pilot does not add password recovery, a production password dataset,
durable mail retries or deployment-specific capacity benchmarks. Keep it
invitation-only. Removing an address and redeploying denies workspace access
but does not delete that account or its stored reports. Suspend the service
to take the pilot offline without affecting the standalone analyzer.
