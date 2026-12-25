// Deploys a new Quietpay contract to Testnet and points the app at it:
//   npm run deploy -- <name of a funded Stellar CLI key>
// Needs Stellar CLI 30 or later.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { toHex } from "../src/lib/field.ts";
import { encodeVerifyingKey } from "../src/lib/verifying-key.ts";

const path = (file: string) => fileURLToPath(new URL(`../../${file}`, import.meta.url));
const key = process.argv[2];
if (!key) throw new Error("Usage: npm run deploy -- <stellar key name>");

const cli = process.env.STELLAR_CLI ?? "stellar";
const stellar = (...args: string[]) =>
  execFileSync(cli, args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();

stellar("contract", "build", "--manifest-path", path("contract/Cargo.toml"), "--locked");

const vk = encodeVerifyingKey(
  JSON.parse(readFileSync(path("circuits/setup/shares_verification_key.json"), "utf8"))
);
mkdirSync(path("build"), { recursive: true });
writeFileSync(
  path("build/vk.json"),
  JSON.stringify({
    alpha: toHex(vk.alpha),
    beta: toHex(vk.beta),
    gamma: toHex(vk.gamma),
    delta: toHex(vk.delta),
    ic: vk.ic.map(toHex)
  })
);

const id = stellar(
  ...["contract", "deploy", "--source-account", key, "--network", "testnet"],
  ...["--wasm", path("contract/target/wasm32v1-none/release/quietpay.wasm")],
  ...["--", "--vk-file-path", path("build/vk.json")]
)
  .split("\n")
  .at(-1);

writeFileSync(
  path("web/src/lib/deployment.ts"),
  `/** Written by \`npm run deploy\`. */\nexport const CONTRACT_ID = "${id}";\n`
);
console.log(`Deployed ${id}`);
