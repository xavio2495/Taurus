# TapeOut in Taurus

TapeOut is a protocol for circuits that live on chain. A **netlist** is the bytes of one circuit, in the format of [TAP-02](https://github.com/TapeOutProtocol/TAPs/blob/main/TAPs/TAP-02.md), and a **processor** is the contract that stores netlists and runs them. Taurus runs on X Layer testnet, and every transaction here uses the processor and relay we [built for testnet](#built-for-testnet).

Taurus uses a circuit where three properties matter:

- **Closed world.** A circuit sees its input bits and its own memory. It cannot read the caller, the gas, the block or another contract, so a check of all inputs covers what it will do for a buyer.
- **One artifact.** The same bytes are checked in the browser, run by the hook, and translated into the auction's proof.
- **Frozen semantics.** TAP-02 fixes what a netlist computes. On X Layer mainnet the circuit upgrade key was renounced when we read it on 2026-12-07.

## Netlists as the trading rule

**In TapeOut's terms.** TAP-02 defines a netlist as a list of records, among them a NAND gate and a LATCH, which holds one bit from one run to the next.

**Use in Taurus.** A launch's rule is such a netlist. Its inputs describe a swap, and its outputs say whether the swap may happen and at which fee. The LATCH bits hold the launch phase. A plain contract could apply the same fee schedule, but a buyer could not run it on every input.

**Where it lives.** [Rule builders](circuits/rules/), the [swap encoding](circuits/rules/schema.js) and its [on-chain twin](contracts/src/RuleSchema.sol).

**How it is checked.** [Tests](circuits/rules/rules.test.js) compare the standard and trap netlists with a reference written in ordinary code, on every input. The [checker](circuits/checker/check.js) runs every input in every reachable state. [Lean certificates](lean/Rules/) prove stated properties of the exact bytes of the standard and flat rules.

**Evidence.** Taping out the first standard rule on testnet: [`0x27abfdde…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x27abfdded20022173e2f4843095bfb55eaaf26c9786ebb16fefcb698b3ef1f24).

## `step` with latch state

**In TapeOut's terms.** TAP-02 gives a processor `step(id, state, inputs)`, which returns the next state and the outputs. It depends on those arguments and the netlist alone.

**Use in Taurus.** The hook calls it on every swap, keeps the returned state for the pool, and reverts a denied swap. The bond calls the same function on a refuter's input and pays only if the bonded sentence breaks. The rule that judges a claim is therefore the rule that trades.

**Where it lives.** [RuleHook](contracts/src/RuleHook.sol) and [LaunchBond](contracts/src/LaunchBond.sol).

**How it is checked.** Contract tests for the [hook](contracts/test/Launch.t.sol) and the [bond](contracts/test/LaunchBond.t.sol). A [conformance test](contracts/test/infra/Conformance.t.sol) tapes our netlists out on TapeOut's live implementation in a mainnet fork and compares `eval` and `step` with our processor on sampled inputs. It also compares circuits of NAND and LATCH records that others have taped out. [ForAll](contracts/src/ForAll.sol) is a second on-chain evaluator that checks every input in one free call per state.

**Evidence.** A sell that ran the rule through the hook: [`0x155b653b…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x155b653b46e67979523b057a635b761f1b37e45f24111eaf1ee6625104e56a8a). A refutation judged by `step`: [`0xca95d50a…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0xca95d50aa641483e53a81a1ad95b0a4ce2f9f2efe2ae52ab7c61383aece18621).

## Netlists as the statement of the auction proof

**In TapeOut's terms.** A combinational netlist, with no LATCH, is a fixed boolean function that `eval` computes.

**Use in Taurus.** One netlist checks that a bid is funded and another computes the clearing price and allocations. A script turns their bytes into the proof circuit gate by gate, so the verifier proves what those netlists compute. The auction checks a proof, which costs less gas than running the netlists and keeps the bids private.

TapeOut's `eval` still serves as a public check. After a fallback reveal, anyone can run the clearing netlist on the revealed bids in a free `eth_call` and compare the price and allocations with the settlement. The gas of this call is listed under [Gas](README.md#gas).

**Where it lives.** [Clearing circuits](circuits/clearing/), the [translator](zk/netlist2circom.js) and the [auction](contracts/src/OpeningAuction.sol).

**How it is checked.** The [clearing tests](circuits/clearing/clearing.test.js) compare the netlist with a reference, and the [proof tests](zk/auction.test.js) exercise the translated circuit. `npm run verify` in `zk/` reads both netlists from the testnet processor, rebuilds the circuit and reports whether the deployed verifier matches it. The conformance test above covers both netlists. A [Lean proof](lean/Clearing/Small.lean) covers a small instance of the clearing rule.

**Evidence.** A settlement by one proof: [`0x8bf8ba2b…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x8bf8ba2b12c08b4e2266d3f6e40a754acd785ddaf9857066115d5b134152f9be). The testnet proving key builds on the public Hermez ceremony with one further contribution and a public beacon.

## `netlist` and `circuitInfo`

**In TapeOut's terms.** TAP-02 processors return a circuit's bytes from `netlist` and its input count, output count, memory bits and record count from `circuitInfo`.

**Use in Taurus.** The factory accepts a rule only with the expected shape and a bounded size, and records a hash of its bytes. The same bytes wire up differently under another input count, so the declared shape is part of the rule. The checker reads the bytes and the shape from chain itself.

**Where it lives.** [LaunchFactory](contracts/src/LaunchFactory.sol) and the [chain reader](circuits/checker/chain.js).

**How it is checked.** [Factory tests](contracts/test/Launch.t.sol) cover refused shapes, [checker tests](circuits/checker/check.test.js) cover the netlists it refuses, [reader tests](circuits/checker/chain.test.js) cover agreement between nodes, and the conformance test compares both calls with TapeOut's.

**Evidence.** A launch in which the factory read the rule: [`0x87fcb3f3…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x87fcb3f37b746fc5dcd0c7b86780970f376e2d9e876d410cf70717858639ee72).

## TapeSend sealed messages

**In TapeOut's terms.** [TAP-10](https://github.com/TapeOutProtocol/TAPs/blob/main/TAPs/TAP-10.md) defines TapeSend: messages posted to a hub, with an inbox for each recipient and a sealed payload format.

**Use in Taurus.** A bidder commits on chain and sends the opening to the prover as a sealed payload, time-locked until bidding closes. After settling, the prover returns each bidder a sealed receipt. TapeSend is the delivery layer, and the auction contract holds the commitments.

**Where it lives.** [Sealing](web/app/auction/seal.ts), [bidding](web/app/auction/bidder.ts) and the [prover](zk/settle.js).

**How it is checked.** [Sealing tests](zk/seal.test.js), [time-lock tests](zk/timelock.test.js) and an [end-to-end run](zk/e2e.js).

**Evidence.** A sealed opening sent on testnet: [`0x68cf6c61…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x68cf6c61e4d8582c704126601906ec5b6f8096c46511fdee28e9c740dfb48119).

## Built for testnet

- **[Processor](contracts/infra/Processor.sol).** A TAP-02 processor for NAND and LATCH netlists, written from the specification, with the same calls, byte format and results. The conformance test checks its `eval` and `step` against TapeOut's live mainnet implementation on a fork.
- **[Message relay](contracts/infra/RelayHub.sol).** TapeSend's `send` call, event and inbox reads, open to any sender.
- **Staged upload.** The processor accepts a netlist larger than one transaction in parts and then tapes it out. The clearing netlist is taped out this way.
