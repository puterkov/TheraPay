# TheraPay scheduling sandbox

Use /scheduling/index.html from the isolated sandbox branch. Build with node scripts/build-scheduling.mjs. The browser loads the original app shell in demo mode. Only test patients are selectable. Local preferences, the random browser key and invitation links belong to the issuing browser profile. WhatsApp opens a recipient chooser. No message is sent by this code.

The sandbox script is independent of clinic scripts, Google Sheets, the registration endpoint and Morning. It only accepts test IDs, never uses phone numbers, and stores offers in script properties for up to seven days (cleanup on next request). The link is a bearer credential for one choice. Its token is in the fragment and is sent via POST. A 24 hour deadline applies. The issuing browser uses a different random capability to read its own offers and mark manual actions. Time zone is Asia/Jerusalem.

This is a public test service with quotas. Do not use real data. Prior to release, integrate the schedule module into the authenticated clinic and its private backend, bind actions to existing patient IDs, add anti-abuse controls, address patient consent and review retention. Never use the shared test backend in a live clinic.
