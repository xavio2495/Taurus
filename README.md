<p align="center"><img src="assets/taurus-banner.svg" alt="Taurus" width="560"></p>

<div align="center">

### **The trading rule is a circuit, and your browser checks it on every input before you buy.**

A token launch on X Layer with a sealed one-price opening, a trading hook that runs the checked circuit, and a launcher's bond that one counterexample takes.

[![License: GPL v3](https://img.shields.io/badge/License-GPL_v3-3fcfaa?style=flat-square)](./LICENSE)
[![Network: X Layer testnet](https://img.shields.io/badge/Network-X_Layer_testnet-222222?style=flat-square)](https://web3.okx.com/explorer/x-layer-testnet)
[![Uniswap v4 hook](https://img.shields.io/badge/Uniswap-v4_hook-FF007A?style=flat-square)](contracts/src/RuleHook.sol)
[![Lean 4](https://img.shields.io/badge/Lean_4-certificates-222222?style=flat-square)](#formal-verification)

**[Why](#why-it-matters)** · **[TapeOut](#built-on-tapeout)** · **[Try it](#try-it)** · **[How it works](#how-it-works)** · **[Code](#feature-code-and-test)** · **[Proof](#proof-on-testnet)** · **[Reproduce](#reproduce-locally)** · **[Deployments](#deployments)**

</div>

<p align="center"><img src="assets/screenshots/home-dark.png" alt="Taurus home page" width="880"><br><sub>The home page lists testnet launches, market trends and recent trades.</sub></p>

<!-- DEMO VIDEO: the user adds the link or embed here. -->
**Demo video:** *to be added.*

| | |
|---|---|
| **Network** | X Layer testnet |
| **Live site** | https://taurus.xavio.dev |
| **Paid check API** | https://taurus-check-api-msko3cnatq-el.a.run.app |

Taurus runs on X Layer testnet, with its own [TAP-02 processor and TapeSend-format relay](TAPEOUT.md#built-for-testnet).

## Why it matters

- **A buyer checks the rule instead of trusting a promise.** The bytes the checker reads are the bytes the hook runs. A circuit cannot see the caller, the gas, the block or another contract, so it cannot treat the checker differently from a buyer.
- **Everyone pays one opening price.** Bids stay sealed until bidding closes, and a proof shows that the price follows from them.
- **A false claim costs the person who made it.** A launcher can bond a sentence about the rule, and anyone with a counterexample takes it.

"Checked" means the rule keeps the stated sentences.

## The problem

A buyer cannot know what a new token's code will do to them. It may block selling, or raise its fee after they are in. Scanners simulate a trade, which shows one path at one moment. The first blocks of a sale go to whoever is fastest. And a claim of safety carries no stake: nothing happens to anyone when it turns out false.

## How Taurus solves it

1. **The rule is a circuit.** A swap goes in as a few facts: buy or sell, its size, the pool's age and the volume traded so far. The rule answers whether it may happen and which fee applies. A little memory holds the launch phase.
2. **The browser computes the card.** It runs the rule on every possible input and writes what holds in plain sentences, or shows the input that breaks one.
3. **The opening is one auction.** One proof sets one price, and the pool opens at it.
4. **There are no side doors into the pool.** Only the launch contract adds liquidity, and it has no way to remove it.
5. **A bond backs a sentence.** Half of a taken bond goes to whoever broke it and half is burned.

### Who it is for, and how it earns

- **Buyers** get a card they can check themselves, and an opening with no first block to snipe.
- **Honest launchers** get a way to show what their fee design can and cannot do.
- **TapeOut** gets circuits that traders pay to run on every swap.
- **X Layer** gets a launch path that its launchpads and wallet users could use.

The contracts take a share of the rule's fee today. Planned sources are a launch fee, a share of auction proceeds, a hook fee, a fee on bonded claims and the paid check API.

## Built on TapeOut

- **Netlists as the rule.** Each launch's trading rule is a TAP-02 netlist of NAND gates and LATCH memory bits.
- **`step` with latch state.** The hook calls it on every swap, and the bond calls it to judge a counterexample.
- **Netlists as the proof statement.** The auction's proof is generated from the clearing and funding netlists on chain.
- **`netlist` and `circuitInfo`.** The factory and the checker read a rule's bytes and declared shape through them.
- **TapeSend message format.** Sealed bid openings and receipts travel as TapeSend sealed payloads.

[TAPEOUT.md](TAPEOUT.md) covers each feature, where it lives and how it is checked.

## Try it

### Quick check, no keys

```sh
git clone --recurse-submodules https://github.com/xavio2495/Taurus && cd Taurus/circuits
node agent/check-launch.js 0    # the standard rule: "verdict": "ok"
node agent/check-launch.js 1    # the trap rule: "refuse", with the swap that triggers it
```

It needs Node and no packages. It reads two public testnet nodes and refuses if they disagree.

### In the browser

1. Open https://taurus.xavio.dev and pick a token. Its page carries the card, computed in your browser, and a line saying whether the chain reaches the same verdicts.
2. Open https://taurus.xavio.dev/token?id=1, a token under a trap rule. The warnings name the swap that springs it.
3. Create a token from a preset or your own circuit, bid in a sealed auction, and follow your tokens and bids under your wallet.

<p align="center"><img src="assets/screenshots/token.png" alt="Token page" width="880"><br><sub>A token page shows each line of the rule card beside price, liquidity and holders.</sub></p>
<p align="center"><img src="assets/screenshots/trade-warnings.png" alt="Trade page with warnings" width="880"><br><sub>Under the trap rule, the warnings sit directly above the order form.</sub></p>

Wallet actions need a little test OKB from the [faucet](https://web3.okx.com/xlayer/faucet).

### As an agent

Run `node circuits/agent/check-launch.js <launch>` before buying, or run `node circuits/agent/mcp.js` as a stdio MCP server that exposes the tool `taurus-check` and never holds a key.

### Buy the check over x402

An agent can also pay for the check. An unpaid request to `/check/<launch>` returns the price: one hundredth of our test payment token, as an x402 `exact` payment. The service settles the signed transfer and then returns the card or the refusal. It charges for a check it returns, and each payment is good for one.

```sh
# needs viem and a testnet key holding the test payment token, which anyone can mint
PAYER_KEY=<testnet key> node circuits/agent/pay-check.js https://taurus-check-api-msko3cnatq-el.a.run.app 0
```

## How it works

A **launch** is one token created through the factory, numbered in order. Its **rule** is the circuit that governs trading in its pool, and the rule's **netlist** is the bytes of that circuit.

### Roles

```mermaid
flowchart LR
    Launcher["Launcher<br/>picks a rule, bonds claims"]
    Bidder["Bidders<br/>sealed bids"]
    Buyer["Buyers and agents<br/>check, then trade"]
    Prover["Prover<br/>proves the clearing"]
    Anyone["Anyone<br/>refutes, or settles a stalled auction"]

    Factory["LaunchFactory"]
    Auction["OpeningAuction"]
    Hook["RuleHook on Uniswap v4"]
    Bond["LaunchBond"]

    Launcher -->|"launch"| Factory
    Launcher -->|"bond"| Bond
    Bidder -->|"commit"| Auction
    Prover -->|"settle with a proof"| Auction
    Factory -->|"creates"| Auction
    Factory -->|"opens the pool and locks liquidity"| Hook
    Buyer -->|"swap"| Hook
    Anyone -->|"counterexample"| Bond
    Anyone -.->|"fallback"| Auction
```

<p align="center"><img src="assets/screenshots/trade.png" alt="Trade page" width="880"><br><sub>The trade page puts the chart, order form and rule check on one screen.</sub></p>

### System architecture

```mermaid
flowchart TB
    subgraph Client["Buyer side"]
        Site["Static site"]
        CLI["taurus-check<br/>CLI and MCP"]
        API["x402 check API"]
    end
    subgraph Chain["X Layer testnet"]
        Factory["LaunchFactory"]
        Token["LaunchToken<br/>plain ERC-20"]
        Hook["RuleHook"]
        PM["Uniswap v4 PoolManager"]
        Proc["Circuit processor"]
        Auction["OpeningAuction"]
        Verifier["ClearingVerifier"]
        Bond["LaunchBond"]
        ForAll["ForAll"]
        Hub["Message hub"]
    end
    Prover["Prover"]
    Drand["drand<br/>public randomness"]

    Site --> Factory
    Site --> Proc
    CLI --> Proc
    API --> Proc
    Site --> ForAll --> Proc
    Factory --> Token
    Factory --> Hook
    Factory --> Auction
    PM --> Hook -->|"step"| Proc
    Bond -->|"step"| Proc
    Auction --> Verifier
    Site -->|"sealed opening"| Hub --> Prover -->|"proof"| Auction
    Drand -.-> Prover
```

### One launch, from rule to trade

```mermaid
sequenceDiagram
    autonumber
    actor L as Launcher
    participant F as LaunchFactory
    participant P as Processor
    actor B as Buyer
    participant H as RuleHook

    L->>P: tape out the rule
    L->>F: launch with that circuit
    F->>P: read the circuit's declared shape
    F->>H: open the pool, record the netlist hash
    B->>P: read the netlist
    B->>B: check every input, write the card
    B->>H: swap
    H->>P: step(state, facts about the swap)
    P-->>H: allow, fee tier, next state
```

The factory refuses a circuit declared with any other shape. The same bytes wire up differently under another input count, so the shape is part of what the buyer relies on. The factory also fixes which currencies a launch can be priced in.

### The sealed auction

```mermaid
sequenceDiagram
    autonumber
    actor B as Bidder
    participant A as OpeningAuction
    participant H as Message hub
    participant D as drand
    participant Pr as Prover

    B->>A: commit to a price and amount, with a deposit
    B->>H: the opening, sealed to the prover and time-locked
    Note over B,H: until bidding closes nobody can read it, the prover included
    D-->>Pr: the key to the time lock, after the close
    Pr->>A: settle with a proof of price and allocations
    Note over A: with no proof, bidders reveal and anyone proves
```

Bids are sealed to the Taurus prover and time-locked until bidding closes. Anyone can settle a stalled auction with the published proving files. The proof circuit is generated gate by gate from the netlists of the clearing rule that is taped out on chain. A bid that is invalid or never opened loses part of its deposit. The auction page also illustrates how the price is found, using the real clearing netlist in the browser.

<p align="center"><img src="assets/screenshots/auction.png" alt="Sealed auction" width="880"><br><sub>An open sale: time left, tokens offered, lowest price and the sealed bid form below.</sub></p>

### Bond and refute

A launcher can bond four kinds of sentence: you can always sell, the fee is at most a stated level, the fee never rises, and buys up to a stated size are never blocked. A refuter first commits to an input, then reveals it. The contract runs the rule on it with `step` and pays only if the sentence breaks.

### Checked on chain as well

`ForAll` asks the same questions of every input in a free call, one call for each state the rule can reach. It is a second evaluator of the netlist, not the processor's own, and tests hold the two to each other. It covers rules that fit a free call.

### Writing a rule

A launcher can take a preset or write one. The formula front end accepts TapeCode's integer expression language and adds a phase that can only move forward. The compiler is our own.

## Feature, code and test

| ID | Feature | Code | Test |
|---|---|---|---|
| R1, R6, R7 | plain token, factory, locked liquidity | `contracts/src/LaunchToken.sol`, `LaunchFactory.sol` | `contracts/test/Launch.t.sol` |
| R2, R10, R11 | rules: standard, trap, presets | `circuits/rules/` | `rules.test.js` |
| R3 | facts a rule sees, and their encoding | `circuits/rules/schema.js`, `contracts/src/RuleSchema.sol` | shared `vectors.json` |
| R4, R5 | rule hook and fee | `contracts/src/RuleHook.sol` | `Launch.t.sol` |
| R8, R9 | checker and card | `circuits/checker/check.js`, `card.js`, `chain.js` | `check.test.js`, `chain.test.js` |
| S1, S6, S7, S9 to S12 | sealed auction | `contracts/src/OpeningAuction.sol` | `OpeningAuction.t.sol` |
| S2, S3 | clearing rule and proof pipeline | `circuits/clearing/`, `zk/` | `clearing.test.js`, `zk/auction.test.js` |
| S4, S5, E2 | sealing, delivery, receipts | `web/app/auction/seal.ts`, `bidder.ts` | `zk/seal.test.js`, `zk/e2e.js` |
| S8 | pool opens at the clearing price | `LaunchFactory.seed` | `Launch.t.sol` |
| D1 to D4 | launcher bond | `contracts/src/LaunchBond.sol`, `circuits/checker/refute.js` | `LaunchBond.t.sol` |
| T2 | Lean certificates | `lean/` | `lake build` |
| T4 | processor matches mainnet | `contracts/infra/Processor.sol` | `test/infra/Conformance.t.sol` |
| E3, E4 | what can still change, two nodes agree | `circuits/checker/chain.js` | `chain.test.js` |
| E5 | rebuild the verifier | `zk/verify-build.js` | `npm run verify` in `zk/` |
| O1 | agent tool | `circuits/agent/check-launch.js`, `mcp.js` | `check-launch.test.js` |
| O2 | paid check over x402 | `deploy/check-api/`, `circuits/agent/pay-check.js` | `x402.test.js` |
| O5 | time-locked bids | `web/app/auction/timelock.ts` | `zk/timelock.test.js` |
| O6 | free on-chain check | `contracts/src/ForAll.sol`, `circuits/checker/onchain.js` | `ForAll.t.sol`, `onchain.test.js` |
| O7 | formula front end | `circuits/rules/formula.js` | `formula.test.js` |
| | token page data | `circuits/checker/market.js` | `market.test.js` |
| | site | `web/` | `web/app/**/*.test.ts`, `web/e2e*.mjs` |

## Proof on testnet

All transactions below are on X Layer testnet, against the contracts under [Deployments](#deployments).

### Launch, buy and sell

Launch 0 uses the standard rule and launch 1 a trap rule that takes nine tenths of a large sell. The checker proves every line for launch 0 and shows warnings, with the triggering swap, for launch 1.

| Step | Transaction |
|---|---|
| launch under the standard rule | [`0x87fcb3f3…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x87fcb3f37b746fc5dcd0c7b86780970f376e2d9e876d410cf70717858639ee72) |
| launch under the trap rule | [`0xfa7c0908…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0xfa7c0908675bf8e5717178ee38b7d2a8555012f064bc58a49fa19187cc639dd4) |
| buy on launch 0 | [`0xd5370c2d…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0xd5370c2d9dc64eb12697c4f1089167194205c2fef0dd160725fd9d23ba2745a9) |
| sell on launch 0 | [`0x155b653b…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x155b653b46e67979523b057a635b761f1b37e45f24111eaf1ee6625104e56a8a) |

The same steps were also done by clicking through the site: a launch [`0x043ded95…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x043ded95d52cad8f2543d13fa5f8c7768f38626829a75125da7bba9d59bb4174) with its bond [`0x555f9f28…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x555f9f288396f3caa48aa39f24b649e6e823b63ee7827ca64a19e59e7a0e277a), then a buy [`0xb12a3da6…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0xb12a3da622bc4d9d8aca1ce8d22ae3ef0dadd16e5e64e8bc5eebaead46f03217) and a sell [`0x2e719dcb…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x2e719dcb831098105b87fe34333aad9263c80687843e597bbdfe756736110d97).

### Sealed auction

Launch 2, with bids placed on the site's auction page by a headless browser holding throwaway wallets, and the other steps sent by script:

| Step | Transaction |
|---|---|
| launch with an auction | [`0x9dda2b94…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x9dda2b9409a21f97af1835a9e42e39a206d5b439cb52834f8dff5844b6fdcf17) |
| commit a sealed bid | [`0x4e2122c6…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x4e2122c6dbdb060489fdea086fc953bf7e3511129403f9598c8cd7fb83390887) |
| send the sealed opening to the prover | [`0x68cf6c61…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x68cf6c61e4d8582c704126601906ec5b6f8096c46511fdee28e9c740dfb48119) |
| settle with one proof | [`0x8bf8ba2b…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x8bf8ba2b12c08b4e2266d3f6e40a754acd785ddaf9857066115d5b134152f9be) |
| open the pool at the clearing price | [`0x0e5dc1c4…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x0e5dc1c47b9e1a0e73a2573c0ca24e98c099e894cc56b94d371dbfbe194ab1b3) |
| winner claims | [`0x103d67ab…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x103d67abb4cb0e49ea011adf152138be0e62ef20c274be80bc5d3ee4bd3547aa) |
| winner sells through the hook | [`0xf5c597ff…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0xf5c597ff7bab90e7f26fb0f32b2d2382695e86fc11de5eb0d0bccf80ab011c93) |

Launch 11 repeated the opening with time-locked bids, placed from the live site (auction [`0xF0dDFAE6…`](https://web3.okx.com/explorer/x-layer-testnet/address/0xF0dDFAE66Ec1ec9287dc89Aeec9470899F334495)). The scheduled prover settled it 221 s after bidding closed: one locked opening sent [`0x9dfc2e44…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x9dfc2e44122768a78e364d03916f2687d952a2c45e946922934dfc541db6ec1c), settlement [`0x5dcbf97b…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x5dcbf97b2311687b7e08a8d5426ab2bf470f68a86ef6cde9c6761d1e616caa3f).

Launch 4 took the fallback path: bidders revealed on chain and the settlement was proved with the published proving files (auction [`0x3A481b88…`](https://web3.okx.com/explorer/x-layer-testnet/address/0x3A481b88E9fa6a31da62015e9f8967Cd968d7B65)). One reveal [`0x2d79f32c…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x2d79f32c518785f43236197a9b1cccbb74f0449abe4065c77dd6cfca80edf4b0), settlement [`0x8d8c765c…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x8d8c765c46266b4dee4099a31584bfef0ac9a322244d485ee970e69ef53f2b26).

### Refute a false claim

The sentence "the rule's fee never rises after your swap" was bonded on launch 0 and launch 1.

| Step | Transaction |
|---|---|
| bond on launch 1 | [`0x799329e4…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x799329e4e0ec11f4771fac9bc738c330c5553b7aa4b1a6bda6fc3db9853d1585) |
| bond on launch 0 | [`0x1c4eee22…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x1c4eee225faa7f1be04dc7445807dfdf8cdb0bd37fa49c1665ecc71bf9116db2) |
| commit to a counterexample | [`0x463d6540…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x463d6540d83b12ace1ea0bdd52998e898dc61ecb47cba85bca21278acedf79cf) |
| refute: half is paid out and half burned | [`0xca95d50a…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0xca95d50aa641483e53a81a1ad95b0a4ce2f9f2efe2ae52ab7c61383aece18621) |

The bond on launch 0 holds against the same inputs. A refutation was also done by clicking through the site: [`0xa2698085…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0xa2698085c2e44f186a569d318f01550618b11a8544579f859411fff52f938d42).

### Paid checks

Against the deployed service, a check of launch 0 returned ok ([`0x1810834c…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x1810834cac90e6343162f2506f9272460408e42ba8a90083fc210e83dd72ba60)) and a check of launch 1 returned a refusal ([`0xea571952…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0xea571952235e194f791cd228e50a607a7801c0f9ed17ce49d4a81d5f75b475e9)).

### Rules and their size

Sizes are of the netlists taped out on our testnet processor. The browser check covers 1,048,576 cases for the standard rule, which is every input in every state it can reach.

| Rule | Circuit ID | NAND | LATCH | Bytes |
|---|---:|---:|---:|---:|
| standard anti-snipe | 6 | 99 | 3 | 705 |
| flat fee | 7 | 8 | 0 | 56 |
| no fee | 8 | 8 | 0 | 56 |
| anti-snipe written as formulas | 9 | 139 | 3 | 985 |
| trap | 2 | 115 | 3 | 817 |
| auction clearing, 16 bids | 5 | 20,554 | 0 | 143,878 |
| bid funding check | 4 | 1,013 | 0 | 7,091 |

The first four are the presets, and each has every card line proved. The formula version behaves as the standard rule on every input.

### Gas

Gas used on our testnet processor, which differs from TapeOut's. A link is a testnet transaction, "test" is execution gas from a contract test on a testnet fork, and "estimate" is a node's estimate.

| Action | Gas | Source |
|---|---:|---|
| deploy Processor | 1,224,831 | [`0x9e00c4be…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x9e00c4be143ff2d29c46c979c3d8baa7617e0b9518a81c9cc5b72c5d1521116e) |
| tape out the first standard rule | 448,291 | [`0x27abfdde…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x27abfdded20022173e2f4843095bfb55eaaf26c9786ebb16fefcb698b3ef1f24) |
| tape out trap rule | 468,834 | [`0xbeca74b4…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0xbeca74b4a84888570e057e90c2382de5936d4bea91e54a6628201495ea150bb4) |
| tape out clearing | 89,872,182 | [`0x9f01d801…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x9f01d80171727886afda4d5407628d545abde6376e8f5fb7a3688eb9bf67b1d2) over several transactions |
| tape out funding | 3,079,603 | [`0xd9293810…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0xd9293810e4c99f2a2af2314b7baa1bbf9e44b3c739fa0e5d5314568d1e1f02f6) |
| deploy RelayHub | 444,633 | [`0x489ca74f…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x489ca74fc36fce33813e4510c6ca94898e00f3288eaf54899b2669c43b8723a2) |
| deploy TestUSDT0 | 908,296 | [`0x2bd1cf97…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x2bd1cf97a61b67afaf0c3c8ecd06ec69bcacf77ecc03f401f2b2055f9e2acb9e) |
| deploy PoolManager | 5,243,595 | [`0x79f8e45b…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x79f8e45b933999fec5a34a445bf931430640a1137a4590e4c895d1eeac923659) |
| deploy StateView | 812,653 | [`0xafc7562a…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0xafc7562abc765f4e79ac32f8264416f4d3694a76ec9d687874eb2338436e9c36) |
| deploy PositionManager | 4,445,497 | [`0x0dc98ad8…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x0dc98ad8241418281aa35fbfb0bda87b6ee158299cee83cee1bf1160e4a2743d) |
| deploy PoolSwapTest | 1,544,929 | [`0x61afb820…`](https://web3.okx.com/explorer/x-layer-testnet/tx/0x61afb820af759c9d56788bd45fc87429ad53f672b365621d28bdddecebf7540d) |
| launch a token and open its pool | 1,130,187 | in journey 1 |
| buy through the rule hook | 321,880 | in journey 1 |
| sell through the rule hook | 260,073 | in journey 1 |
| commit a bid | 97,115 | test |
| settle (16 bids) | 794,922 | test |
| verify the clearing proof | 421,569 | test |
| claim | 52,109 | test |
| bond a claim on the card | 166,333 | in journey 3 |
| commit a refutation | 44,146 | in journey 3 |
| refute a false claim (rule run twice) | 256,326 | in journey 3 |
| run the standard rule once with `step` | 101,027 | estimate for the whole call |
| run the clearing netlist once with `eval`, a free call | 6,419,549 | estimate for the whole call, all inputs zero |

The free on-chain check costs 20.6 million gas for one state of the standard rule, within the 50 million that the public testnet nodes allow a free call. From a fit to the measured sizes, a rule of up to about 370 NAND fits one such call.

### Tests

| Check | Result | Command |
|---|---|---|
| circuits, checker, agent tool | 35 pass, 2 fork tests skipped by default | `npm test` in `circuits/` |
| contracts, local and on a testnet fork | 78 pass, 3 skipped | `forge test` |
| our processor against TapeOut's mainnet `eval` and `step`, on a fork | 3 of 3 | `forge test --match-contract Conformance` |
| site unit tests | 24 of 24 | `node --test` in `web/` |

### Formal verification

| Certificate | Statement | Scope |
|---|---|---|
| `lean/Rules/FeeNeverRises.lean` | a sell is never denied and the fee never rises after a swap | the standard rule's exact bytes, all inputs and states |
| `lean/Rules/Flat.lean` | every swap is allowed at one fixed fee | the two flat presets' exact bytes |
| `lean/Clearing/Small.lean` | the price is the lowest accepted bid | a small instance of the clearing rule |

The proofs are complete and rest on Lean's standard axioms.

## Reproduce locally

Clone with submodules. You need Node 24, Foundry and Lean (version in `lean/lean-toolchain`).

```bash
cd circuits && npm test

# auction tests need proof fixtures: circom and a powers-of-tau file, see zk/build.js
cd ../zk && npm ci && PTAU=<file> npm run build && npm run fixtures && npm test
cd ../contracts && node script/netlists.mjs && forge test
XLAYER_TESTNET_FORK_RPC=https://testrpc.xlayer.tech forge test     # against the deployed contracts
FORK_RPC=https://rpc.xlayer.tech forge test --match-contract Conformance

cd ../lean && lake build

cd ../zk && npm run verify     # is the deployed verifier the one these netlists and our key imply?

cd ../web && npm ci && node --test app/*.test.ts app/*/*.test.ts && npm run dev
```

`npm run verify` runs on Linux x64. It downloads circom, the public powers of tau and our proving key, reads the netlists from chain, and ends with a `match` line. A match means the verifier belongs to this circuit. The testnet proving key builds on the public Hermez ceremony with one further contribution and a public beacon. The proving files are in the [release](https://github.com/xavio2495/Taurus/releases/tag/auction-keys-1952-v3).

## Deployments

| Contract | Address | Role |
|---|---|---|
| LaunchFactory | [`0xc4e06E45db9d4bb863188D72C261C9a5D0cE9b26`](https://web3.okx.com/explorer/x-layer-testnet/address/0xc4e06E45db9d4bb863188D72C261C9a5D0cE9b26) | creates the token and its pool; holds the liquidity |
| RuleHook | [`0x002297C47A3Eca9c18bC7da5390126fcd92De844`](https://web3.okx.com/explorer/x-layer-testnet/address/0x002297C47A3Eca9c18bC7da5390126fcd92De844) | runs the rule on every swap; only the factory adds liquidity |
| LaunchBond | [`0x23AAD2b867ca98D27E3Ef5f4bBD28cDDED242686`](https://web3.okx.com/explorer/x-layer-testnet/address/0x23AAD2b867ca98D27E3Ef5f4bBD28cDDED242686) | bonds on the card's sentences |
| TokenMetadata | [`0x955E3a4E4C01e159c1d5De192811e9B9df2e6354`](https://web3.okx.com/explorer/x-layer-testnet/address/0x955E3a4E4C01e159c1d5De192811e9B9df2e6354) | a launcher's description, image and links, written once; not checked, not part of the card |
| ForAll | [`0xa3f7C1a44b6338950CBA8bC14F73ea59435cd0C3`](https://web3.okx.com/explorer/x-layer-testnet/address/0xa3f7C1a44b6338950CBA8bC14F73ea59435cd0C3) | checks a rule's claims on every input, one free call per state |
| PaymentToken | [`0x10AE647F58c83B083B6f3Ae2C813268B27003eed`](https://web3.okx.com/explorer/x-layer-testnet/address/0x10AE647F58c83B083B6f3Ae2C813268B27003eed) | test stablecoin with EIP-3009 for the paid check API; anyone can mint it |
| AuctionDeployer | [`0x3e895757C7cFF314B7AA565dBD070B3a9500D8df`](https://web3.okx.com/explorer/x-layer-testnet/address/0x3e895757C7cFF314B7AA565dBD070B3a9500D8df) | creates opening auctions |
| ClearingVerifier | [`0xfdcbce1f64ac32b009f059d83e8c60623a77d90f`](https://web3.okx.com/explorer/x-layer-testnet/address/0xfdcbce1f64ac32b009f059d83e8c60623a77d90f) | checks the clearing proof for factory auctions |
| Processor | [`0x6d6780Ce7a4a2E8d6bd9D5d5f911F4d429C303ec`](https://web3.okx.com/explorer/x-layer-testnet/address/0x6d6780Ce7a4a2E8d6bd9D5d5f911F4d429C303ec) | our TAP-02 processor for testnet |
| RelayHub | [`0xf71bC3398FD37f7Bf43cc3f7f7Ccb0fBD2265913`](https://web3.okx.com/explorer/x-layer-testnet/address/0xf71bC3398FD37f7Bf43cc3f7f7Ccb0fBD2265913) | our TapeSend-format relay for testnet |
| PoolManager | [`0x14691Bb158d6673A4f625ECb831A8091Ee43F2af`](https://web3.okx.com/explorer/x-layer-testnet/address/0x14691Bb158d6673A4f625ECb831A8091Ee43F2af) | Uniswap v4 (our deployment, unmodified) |
| PositionManager | [`0xAC6cd8e30AA7bA6CA1A2e2E7F28201fA7Ca8D96A`](https://web3.okx.com/explorer/x-layer-testnet/address/0xAC6cd8e30AA7bA6CA1A2e2E7F28201fA7Ca8D96A) | Uniswap v4 |
| StateView | [`0x9D244926160Bcbb9f9a2fe8eD633ab5BbB4bD069`](https://web3.okx.com/explorer/x-layer-testnet/address/0x9D244926160Bcbb9f9a2fe8eD633ab5BbB4bD069) | Uniswap v4 |
| PoolSwapTest | [`0xEdDba77ECE0438576728753CAf77d34748A41E2c`](https://web3.okx.com/explorer/x-layer-testnet/address/0xEdDba77ECE0438576728753CAf77d34748A41E2c) | test router used for trading |
| TestUSDT0 | [`0x4C8224eE82dB7Cf386520F2e88C8845f7F9713A4`](https://web3.okx.com/explorer/x-layer-testnet/address/0x4C8224eE82dB7Cf386520F2e88C8845f7F9713A4) | test stablecoin that anyone can mint |
| PoseidonT5 | [`0x58d3fa00d37bc75f0215c7d1e0bc401e6c3d5677`](https://web3.okx.com/explorer/x-layer-testnet/address/0x58d3fa00d37bc75f0215c7d1e0bc401e6c3d5677) | hash library used by the auction |
| OpeningAuction | [`0x1105b90212c90f63e4c9e9f72d0c878c7cdba5c3`](https://web3.okx.com/explorer/x-layer-testnet/address/0x1105b90212c90f63e4c9e9f72d0c878c7cdba5c3) | standalone demo auction |
| Permit2 | [`0x000000000022D473030F116dDEE9F6B43aC78BA3`](https://web3.okx.com/explorer/x-layer-testnet/address/0x000000000022D473030F116dDEE9F6B43aC78BA3) | already on testnet |

The prover's public key is fixed in the factory.

## What was built during the event

Everything in this repository was written during the event, as the git history shows: the circuits and checker, the hook, factory and bond, the auction and its proof pipeline, the testnet processor and relay, the certificates, the agent tools and the site. The circuit builder, byte evaluator and Lean netlist semantics began as copies of our own research code, written earlier during the event.

## Built with

TapeOut netlist and TapeSend message formats, X Layer, Uniswap v4, Foundry, circom and snarkjs, drand and tlock, Lean 4, viem, Next.js, shadcn/ui and x402.

## License

The repository is GPL-3.0, see [LICENSE](./LICENSE). Individual files are as marked, and the Solidity sources are MIT.
