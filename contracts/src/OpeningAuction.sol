// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {PoseidonT5} from "poseidon-solidity/PoseidonT5.sol";

interface IClearingVerifier {
    function verifyProof(uint256[2] calldata a, uint256[2][2] calldata b, uint256[2] calldata c, uint256[36] calldata p)
        external
        view
        returns (bool);
}

interface IERC20 {
    function balanceOf(address) external view returns (uint256);
    function transfer(address, uint256) external returns (bool);
    function transferFrom(address, address, uint256) external returns (bool);
}

/// Sealed uniform-price auction of `supplyLots` lots of a token among at most 16 bids.
/// A price is a number of ticks per lot; a deposit is a whole number of ticks.
/// A bid that is underfunded, below the reserve, for nothing, or never opened loses forfeitBps of its deposit.
/// When all 16 slots are taken, a strictly larger deposit evicts the smallest one, which is refunded at once.
/// Accepted limits: someone holding several bids may reveal only some in the fallback, at forfeitBps for each one
/// withheld; bids at the same price are filled in slot order; a bid can be evicted in the last block of bidding.
/// The holder of proverKey can read every sealed bid as soon as it is sent.
/// Timeline: commit < commitEnd <= sealed settle < proveEnd <= reveal < revealEnd <= open settle < voidAt <= refunds.
contract OpeningAuction {
    uint256 public constant N = 16;
    uint256 internal constant PRICE_BITS = 12;
    uint256 internal constant QTY_BITS = 8;
    uint256 internal constant DEPOSIT_BITS = PRICE_BITS + QTY_BITS;
    uint256 internal constant VALID_SHIFT = PRICE_BITS + N * QTY_BITS;
    // the reveal and settle windows outlast the chain's 12 hour forced inclusion
    uint256 public constant MIN_PROVE_WINDOW = 10 minutes;
    uint256 public constant MAX_PROVE_WINDOW = 1 days;
    uint256 public constant MIN_REVEAL_WINDOW = 1 days;
    uint256 public constant MIN_SETTLE_WINDOW = 1 days;
    uint256 public constant MIN_FORFEIT_BPS = 500;
    uint256 public constant MAX_FORFEIT_BPS = 1000;
    uint256 internal constant DEPOSITS_PER_FIELD = 12;
    uint256 internal constant FIELD = 21888242871839275222246405745257275088548364400416034343698204186575808495617;

    struct Config {
        address token;
        address currency; // address(0) = native coin
        address seller; // receives proceeds, forfeits and unsold tokens
        IClearingVerifier verifier;
        bytes32 proverKey; // X25519 key that openings are sealed to
        uint256 lot; // token units per lot
        uint256 tick; // currency units per price step
        uint256 supplyLots;
        uint256 reservePrice; // in ticks
        uint256 minDepositTicks;
        uint256 forfeitBps; // share of the deposit lost by a bid that is not revealed in the fallback
        uint256 commitEnd;
        uint256 proveEnd;
        uint256 revealEnd;
        uint256 voidAt;
    }

    struct Bid {
        address bidder;
        uint32 depositTicks;
        bool revealed;
        bool claimed;
        uint256 commitment;
    }

    Config internal config;
    Bid[] public bids;
    bool public settled;
    bool public withdrawn;
    uint256 public clearingPrice; // in ticks
    uint256[N] public allocation; // in lots
    uint256 internal forfeited; // bit i set = bid i was invalid or left out of the settled result
    mapping(address => uint256) public refunds; // refunds of evicted bids that could not be pushed
    uint256 private entered;

    event Committed(uint256 indexed index, address indexed bidder, uint256 commitment, uint256 depositTicks);
    event Revealed(uint256 indexed index, uint256 price, uint256 qty, uint256 salt);
    event Settled(uint256 clearingPrice, uint256[N] allocation, uint256 forfeited);
    event Evicted(uint256 indexed index, address indexed bidder, uint256 refund);

    error BadConfig();
    error WrongPhase();
    error Full();
    error BadDeposit();
    error BadCommitment();
    error BadOpening();
    error BadProof();
    error NotFunded();
    error Done();
    error NotSeller();
    error TransferFailed();
    error Reentered();

    constructor(Config memory c) {
        if (
            c.supplyLots == 0 || c.supplyLots >= 1 << (QTY_BITS + 4) || c.reservePrice == 0
                || c.reservePrice >= 1 << PRICE_BITS || c.minDepositTicks == 0 || c.minDepositTicks >= 1 << DEPOSIT_BITS
                || c.lot == 0 || c.tick == 0 || c.forfeitBps < MIN_FORFEIT_BPS || c.forfeitBps > MAX_FORFEIT_BPS
                || c.commitEnd <= block.timestamp || c.proveEnd < c.commitEnd + MIN_PROVE_WINDOW
                || c.proveEnd > c.commitEnd + MAX_PROVE_WINDOW || c.revealEnd < c.proveEnd + MIN_REVEAL_WINDOW
                || c.voidAt < c.revealEnd + MIN_SETTLE_WINDOW
        ) revert BadConfig();
        config = c;
    }

    function getConfig() external view returns (Config memory) {
        return config;
    }

    function bidCount() external view returns (uint256) {
        return bids.length;
    }

    /// commitment = Poseidon(price, qty, salt, bidder). `amount` is the deposit in currency units; for a token
    /// currency, what actually arrives is what counts.
    function commit(uint256 commitment, uint256 amount) external payable {
        if (entered != 0) revert Reentered();
        entered = 1;
        Config storage c = config;
        if (block.timestamp >= c.commitEnd) revert WrongPhase();
        if (IERC20(c.token).balanceOf(address(this)) < c.supplyLots * c.lot) revert NotFunded();
        if (commitment == 0 || commitment >= FIELD) revert BadCommitment();
        if (c.currency == address(0)) {
            if (msg.value != amount) revert BadDeposit();
        } else {
            if (msg.value != 0) revert BadDeposit();
            uint256 before = IERC20(c.currency).balanceOf(address(this));
            _call(c.currency, abi.encodeCall(IERC20.transferFrom, (msg.sender, address(this), amount)));
            amount = IERC20(c.currency).balanceOf(address(this)) - before;
        }
        uint256 ticks = amount / c.tick;
        if (amount % c.tick != 0 || ticks < c.minDepositTicks || ticks >= 1 << DEPOSIT_BITS) revert BadDeposit();

        uint256 index = bids.length;
        if (index < N) {
            bids.push(Bid(msg.sender, uint32(ticks), false, false, commitment));
        } else {
            // the smallest deposit goes, the latest of equals first; the newcomer takes its slot
            index = 0;
            for (uint256 i = 1; i < N; i++) {
                if (bids[i].depositTicks <= bids[index].depositTicks) index = i;
            }
            Bid memory out = bids[index];
            if (ticks <= out.depositTicks) revert Full();
            bids[index] = Bid(msg.sender, uint32(ticks), false, false, commitment);
            _refundEvicted(index, out.bidder, uint256(out.depositTicks) * c.tick);
        }
        emit Committed(index, msg.sender, commitment, ticks);
        entered = 0;
    }

    // pushed, but a recipient that refuses must not be able to keep its slot, so it is then owed instead
    function _refundEvicted(uint256 index, address to, uint256 amount) private {
        emit Evicted(index, to, amount);
        address currency = config.currency;
        bool ok;
        if (currency == address(0)) {
            // no return data is copied, and little gas is given: enough for a plain wallet
            assembly {
                ok := call(30000, to, amount, 0, 0, 0, 0)
            }
        } else {
            bytes memory ret;
            (ok, ret) = currency.call(abi.encodeCall(IERC20.transfer, (to, amount)));
            ok = ok && (ret.length == 0 || abi.decode(ret, (bool)));
        }
        if (!ok) refunds[to] += amount;
    }

    /// Collects a refund that could not be pushed when the bid was evicted.
    function claimRefund() external {
        uint256 amount = refunds[msg.sender];
        refunds[msg.sender] = 0;
        _pay(msg.sender, amount);
    }

    /// Fallback when no sealed proof arrived: publish an opening. Anyone holding it may submit it.
    function reveal(uint256 i, uint256 price, uint256 qty, uint256 salt) external {
        if (settled || block.timestamp < config.proveEnd || block.timestamp >= config.revealEnd) revert WrongPhase();
        Bid storage b = bids[i];
        if (
            price >= 1 << PRICE_BITS || qty >= 1 << QTY_BITS || salt >= FIELD
                || PoseidonT5.hash([price, qty, salt, uint256(uint160(b.bidder))]) != b.commitment
                // an invalid bid stays unrevealed, so it forfeits even if nobody ever settles
                || price < config.reservePrice || qty == 0 || price * qty > b.depositTicks
        ) revert BadOpening();
        b.revealed = true;
        emit Revealed(i, price, qty, salt);
    }

    /// `result` = price | allocation[i] << (12 + 8i) | valid[i] << (140 + i). Open to anyone: the proof is what is trusted.
    function settle(uint256[2] calldata a, uint256[2][2] calldata b, uint256[2] calldata c, uint256 result) external {
        if (settled) revert Done();
        bool sealedPath = block.timestamp >= config.commitEnd && block.timestamp < config.proveEnd;
        bool openPath = block.timestamp >= config.revealEnd && block.timestamp < config.voidAt;
        if (!sealedPath && !openPath) revert WrongPhase();

        uint256[36] memory p = _publicSignals(openPath);
        p[0] = result;
        if (!config.verifier.verifyProof(a, b, c, p)) revert BadProof();

        settled = true;
        // empty and excluded slots are never valid, so this also covers bids that were not revealed
        forfeited = ~(result >> VALID_SHIFT) & ((1 << bids.length) - 1);
        clearingPrice = result & ((1 << PRICE_BITS) - 1);
        for (uint256 i = 0; i < N; i++) {
            allocation[i] = (result >> (PRICE_BITS + i * QTY_BITS)) & ((1 << QTY_BITS) - 1);
        }
        emit Settled(clearingPrice, allocation, forfeited);
    }

    /// Order: result, commit[16], bidder[16], deposits[2], params. Empty and excluded slots stay zero.
    function _publicSignals(bool onlyRevealed) internal view returns (uint256[36] memory p) {
        for (uint256 i = 0; i < bids.length; i++) {
            Bid storage bid = bids[i];
            if (onlyRevealed && !bid.revealed) continue;
            p[1 + i] = bid.commitment;
            p[1 + N + i] = uint256(uint160(bid.bidder));
            p[1 + 2 * N + i / DEPOSITS_PER_FIELD] |=
                uint256(bid.depositTicks) << ((i % DEPOSITS_PER_FIELD) * DEPOSIT_BITS);
        }
        p[35] = config.reservePrice | (config.supplyLots << PRICE_BITS);
    }

    function _voided() internal view returns (bool) {
        return !settled && block.timestamp >= config.voidAt;
    }

    function _forfeit(uint256 i) internal view returns (uint256) {
        bool forfeits = settled ? (forfeited >> i) & 1 == 1 : _voided() && !bids[i].revealed;
        return forfeits
            ? uint256(bids[i].depositTicks) * config.tick * config.forfeitBps / 10_000
            : 0;
    }

    /// Pays bid `i` its tokens and unspent deposit. If nobody settled by voidAt, the whole deposit,
    /// less the forfeit for a bid that was never revealed.
    function claim(uint256 i) external {
        if (!settled && !_voided()) revert WrongPhase();
        Bid storage bid = bids[i];
        if (bid.claimed) revert Done();
        bid.claimed = true;
        Config storage c = config;
        uint256 won = allocation[i];
        uint256 refund = uint256(bid.depositTicks) * c.tick - won * clearingPrice * c.tick - _forfeit(i);
        if (won != 0) _call(c.token, abi.encodeCall(IERC20.transfer, (bid.bidder, won * c.lot)));
        _pay(bid.bidder, refund);
    }

    /// Sends the seller the proceeds, forfeits and unsold tokens, once. Only the seller may call it, so a seller
    /// that runs many launches can attribute what arrives by its balance change.
    function withdraw() external {
        if (msg.sender != config.seller) revert NotSeller();
        if (!settled && !_voided()) revert WrongPhase();
        if (withdrawn) revert Done();
        withdrawn = true;
        Config storage c = config;
        uint256 sold;
        uint256 forfeits;
        for (uint256 i = 0; i < bids.length; i++) {
            sold += allocation[i];
            forfeits += _forfeit(i);
        }
        uint256 unsold = (c.supplyLots - sold) * c.lot;
        if (unsold != 0) _call(c.token, abi.encodeCall(IERC20.transfer, (c.seller, unsold)));
        _pay(c.seller, sold * clearingPrice * c.tick + forfeits);
    }

    function _pay(address to, uint256 amount) internal {
        if (amount == 0) return;
        if (config.currency == address(0)) {
            (bool ok,) = to.call{value: amount}("");
            if (!ok) revert TransferFailed();
        } else {
            _call(config.currency, abi.encodeCall(IERC20.transfer, (to, amount)));
        }
    }

    // accepts tokens that return nothing (USDT style) and rejects a false return or a codeless target
    function _call(address token, bytes memory data) internal {
        (bool ok, bytes memory ret) = token.call(data);
        if (!ok || (ret.length == 0 ? token.code.length == 0 : !abi.decode(ret, (bool)))) revert TransferFailed();
    }
}
