// Makes the VAPID key pair for web push (src/webpush.ts) and, with --set, stores it as Worker secrets.
//
//   node scripts/vapid-keys.mjs          prints the public key only (the private key is never printed)
//   node scripts/vapid-keys.mjs --set    makes a new pair and runs `wrangler secret put` for both
//
// Making a new pair later means every device must turn push on again (their subscriptions are tied
// to the public key), so run --set once.
import { spawnSync } from "node:child_process";
import { webcrypto as crypto } from "node:crypto";

const b64u = (bytes) => Buffer.from(bytes).toString("base64url");
const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const publicKey = b64u(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)));
const privateKey = (await crypto.subtle.exportKey("jwk", pair.privateKey)).d;

if (process.argv.includes("--set")) {
  for (const [name, value] of [["VAPID_PUBLIC_KEY", publicKey], ["VAPID_PRIVATE_KEY", privateKey]]) {
    const r = spawnSync("npx", ["wrangler", "secret", "put", name], { input: value, stdio: ["pipe", "inherit", "inherit"] });
    if (r.status !== 0) process.exit(r.status ?? 1);
  }
  console.log("VAPID keys stored as Worker secrets. Turn on push in the dashboard under Settings → Notifications.");
} else {
  console.log(`A new public key (nothing stored): ${publicKey}\nRun with --set to make a pair and store it as Worker secrets.`);
}
