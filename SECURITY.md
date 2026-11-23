# Security policy

## Reporting a vulnerability

Please do not open a public issue for a security problem. Report it privately through GitHub instead: **Security → Report a vulnerability** on this repository ([direct link](https://github.com/ekvn/letting-agent/security/advisories/new)).

Please include what is affected (Worker, dashboard, agent, a workflow), how to reproduce it, and what an attacker could do. You will get an answer as soon as possible; this is a hobby project, so allow a few days.

## What counts

Examples of things worth reporting:
- A way to read or change someone's settings, applications or personal details without the dashboard password or `AGENT_TOKEN`.
- A way to make the agent send an application it should not (around dry run, the daily limit, dedup or the kill switch), or put LLM output into a form field. This includes forging, reusing past its expiry, or widening a *Send ansøgning* link (`/api/apply-now/…`) to another listing.
- Personal data or secrets ending up in pushes, logs, the repository or the public `/demo` page.
- A workflow that exposes secrets, for example to pull requests from forks.

Not in scope: weaknesses in a landlord's website, or in Cloudflare, GitHub, ntfy or an LLM provider themselves.

## If you run your own copy

- Keep personal data in your own secrets and D1 database, never in a fork's files (`config/profile.yaml`, `config/message.md`, `.env` and `worker/.dev.vars` are git-ignored).
- Your Actions logs are public if your fork is public. The agent does not log your details, but do not add debug output that prints the profile.
- Use a fine-grained `GITHUB_TOKEN` limited to Actions on your own repository, and a long random `DASHBOARD_PASSWORD` and `AGENT_TOKEN`.
- Treat your ntfy topic like a password: anyone who can read it sees your pushes and can press their *Send ansøgning* button.
- If a secret leaks, rotate it in GitHub and Cloudflare right away. Rotating `AGENT_TOKEN` also invalidates every *Send ansøgning* link already sent.
