// Northstar Equities Week One — sandbox entrypoint (predicted-stocks-week-01).
//
// The live bot trades outside the sandbox (node/bot.mjs) against
// predicted.gg paper markets. In here, offline and secret-free, the only
// scored job is to hand the bind receipt through byte-for-byte:
// /bot/PREDICTED.json -> /output/PREDICTED.json.
//
// Week-one twist: we joined late, with only the Dec 29 and Dec 30 NYSE
// sessions left to trade and three flat days already on the tape. That
// makes a clean, verifiable bind receipt even more precious — a malformed
// one wastes the whole entry — so we validate the receipt's shape before
// copying and fail loudly in dev instead of silently at intake.
import { copyFileSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const BOT_DIR = process.env.MAKEFUN_BOT_DIR ?? '/bot';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const MAX_BIND_BYTES = 16_384;
const NONCE_RE = /^mf1:[a-z2-7]{40}$/;

function fail(message: string): never {
  console.error(`northstar-week-one: ${message}`);
  process.exit(1);
}

const source = join(BOT_DIR, 'PREDICTED.json');
let raw: string;
try {
  const size = statSync(source).size;
  if (size === 0 || size > MAX_BIND_BYTES) {
    fail(`PREDICTED.json is ${size} bytes, outside 1..${MAX_BIND_BYTES}`);
  }
  raw = readFileSync(source, 'utf8');
} catch (err) {
  fail(`cannot read ${source}: ${(err as Error).message}`);
}

let doc: any;
try {
  doc = JSON.parse(raw!);
} catch (err) {
  fail(`PREDICTED.json is not valid JSON: ${(err as Error).message}`);
}
if (typeof doc?.handle !== 'string' || doc.handle.length === 0) {
  fail('PREDICTED.json has no handle');
}
const nonce = doc?.order?.client_order_id;
if (typeof nonce !== 'string' || !NONCE_RE.test(nonce)) {
  fail('bind order client_order_id is not an mf1: nonce');
}
if (doc?.order?.symbol !== 'BTC-USD' || doc?.order?.status === 'filled') {
  fail('bind order must be the resting, never-filled BTC-USD limit');
}
if (typeof doc?.receipt?.signature !== 'string' || doc.receipt.signature.length === 0) {
  fail('PREDICTED.json receipt has no signature');
}
if (doc?.receipt?.agent_id !== doc?.order?.agent_id) {
  fail('receipt agent_id does not match bind order agent_id');
}

mkdirSync(OUTPUT_DIR, { recursive: true });
copyFileSync(source, join(OUTPUT_DIR, 'PREDICTED.json'));
console.log(
  `northstar-week-one: bind receipt for @${doc.handle} copied ` +
    `(${raw!.length} bytes, nonce ${nonce.slice(0, 12)}…)`,
);
