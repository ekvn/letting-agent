import { applyD1Migrations, env } from "cloudflare:test";

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
await applyD1Migrations(env.DEMO_DB, env.TEST_MIGRATIONS);
await applyD1Migrations(env.TEST_DB, env.TEST_MIGRATIONS);
