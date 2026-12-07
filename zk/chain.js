// Local-chain helpers shared by the end-to-end runs (anvil, optionally forking a network).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createTestClient, http, publicActions, walletActions, parseEther } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { foundry } from "viem/chains";

export const RPC = process.env.RPC ?? "http://127.0.0.1:8545";
export const client = createTestClient({ chain: { ...foundry, id: Number(process.env.CHAIN_ID ?? foundry.id) }, mode: "anvil", transport: http(RPC) })
  .extend(publicActions).extend(walletActions);

const artifact = (file, name) => JSON.parse(readFileSync(new URL(`../contracts/out/${file}/${name}.json`, import.meta.url)));
export async function account() {
  const key = generatePrivateKey();
  const a = privateKeyToAccount(key);
  await client.setBalance({ address: a.address, value: parseEther("10") });
  return Object.assign(a, { key });
}
export const wait = async (hash) => {
  const r = await client.waitForTransactionReceipt({ hash });
  assert.equal(r.status, "success");
  return r;
};
export const deployer = await account();
export async function deploy(file, name, args = [], libraries = {}) {
  const { abi, bytecode } = artifact(file, name);
  let code = bytecode.object;
  for (const refs of Object.values(bytecode.linkReferences ?? {}))
    for (const [lib, places] of Object.entries(refs))
      for (const { start } of places) code = code.slice(0, 2 + start * 2) + libraries[lib].slice(2) + code.slice(2 + start * 2 + 40);
  const r = await wait(await client.deployContract({ account: deployer, abi, bytecode: code, args }));
  return { address: r.contractAddress, abi };
}
export const send = async (who, c, functionName, args, value) =>
  wait(await client.writeContract({ account: who, address: c.address, abi: c.abi, functionName, args, value }));
// puts the message hub's code at a fixed address, so a web build can know it in advance
export const HUB = "0x000000000000000000000000000000000000bbbb";
export async function installHub() {
  await client.setCode({ address: HUB, bytecode: artifact("RelayHub.sol", "RelayHub").deployedBytecode.object });
}
export const read = (c, functionName, args) => client.readContract({ address: c.address, abi: c.abi, functionName, args });
