declare module "*?raw" {
  const content: string;
  export default content;
}
declare namespace Cloudflare {
  interface Env {
    STATE: KVNamespace;
    DB: D1Database;
    DEMO_DB: D1Database;
    TEST_DB: D1Database;
    ASSETS: Fetcher;
    TEST_MIGRATIONS: import("cloudflare:test").D1Migration[];
  }
}
