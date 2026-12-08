// Refute a bonded claim from the launch page, on a local fork of testnet (no key, nothing is broadcast):
// the launcher bonds "fee never rises" on the trap launch, a browser wallet refutes it and receives half.
// Setup as in e2e-fork.mjs, then: node e2e-bond.mjs
// Also: a rule whose pin counts differ from the schema is refused, with nothing shown as proved.
// Env: CHROMIUM (browser binary), SHOTS (screenshot folder), LAUNCH_ID (a launch with a false claim).
import assert from "node:assert/strict";
import { parseAbi, parseEther } from "viem";
import { RPC, SHOTS, as, client, deployments, start } from "./e2e-fork.mjs";

const launchId = BigInt(process.env.LAUNCH_ID ?? 1);
const { LaunchFactory, LaunchBond } = deployments("1952-launch");
const abi = parseAbi([
  "struct Launch { address token; address quote; address launcher; address auction; uint256 circuitId; bytes32 netlistHash; bytes32 poolId; }",
  "function getLaunch(uint256) view returns (Launch)",
  "function post(uint256 launchId, uint8 kind, uint16 param, address currency, uint256 amount) payable returns (uint256)",
]);

const { launcher } = await client.readContract({ address: LaunchFactory, abi, functionName: "getLaunch", args: [launchId] });
const amount = parseEther("0.002");
const posted = await client.writeContract({
  account: await as(launcher), address: LaunchBond, abi, functionName: "post",
  args: [launchId, 2, 0, "0x0000000000000000000000000000000000000000", amount], value: amount,
});
await client.mine({ blocks: 1 });
await client.waitForTransactionReceipt({ hash: posted });

const me = "0x00000000000000000000000000000000000b1dde";
const { page, problems, miner, url, appears, stop } = await start(me);
try {
  await page.goto(`${url}/token?id=${launchId}`);
  await appears(page.getByText("Refute it: you receive half; half is burned"));
  // the trap's warnings are readable as the page opens
  assert.ok(await page.getByText("Some swaps pay a 90% fee.").isVisible(), "the warning sentence is visible without a click");
  await page.screenshot({ path: `${SHOTS}/bond-open.png`, fullPage: true });
  const burn = "0x000000000000000000000000000000000000dEaD";
  const [before, burned] = await Promise.all([client.getBalance({ address: me }), client.getBalance({ address: burn })]);
  await page.getByRole("button", { name: "Refute" }).click();
  await appears(page.getByText(/^Refuted\./), 120_000);
  await page.screenshot({ path: `${SHOTS}/bond-refuted.png`, fullPage: true });
  const gained = (await client.getBalance({ address: me })) - before;
  console.log("refuter's balance change, after gas:", gained.toString(), "wei of a", amount.toString(), "wei bond");
  assert.equal((await client.getBalance({ address: burn })) - burned, amount / 2n, "half is burned");
  assert.ok(gained > 0n && gained <= amount / 2n, "the refuter receives the other half, less gas");
  assert.equal(await page.getByRole("button", { name: "Refute" }).count(), 0);

  // the factory refuses to create such a launch, so the wrong pin count is put into the node's answer
  clearInterval(miner);
  await page.route(`${RPC}/**`, async (route) => {
    const body = route.request().postDataJSON();
    if (body.method !== "eth_call" || !body.params[0].data.startsWith("0x084d60f1")) return route.continue(); // circuitInfo
    const response = await route.fetch();
    const reply = await response.json();
    reply.result = "0x" + (19).toString(16).padStart(64, "0") + reply.result.slice(66);
    await route.fulfill({ response, json: reply });
  });
  await page.reload();
  await appears(page.getByText("this rule's pin counts don't match the schema"), 60_000);
  assert.equal(await page.getByText("Proved:").count(), 0, "nothing is shown as proved");
  assert.equal(await page.getByRole("form", { name: "Order" }).count(), 0, "no trading");
  await page.screenshot({ path: `${SHOTS}/refused.png`, fullPage: true });
  assert.deepEqual(problems, []);
  console.log("bond e2e ok", SHOTS);
} finally {
  await stop();
}
