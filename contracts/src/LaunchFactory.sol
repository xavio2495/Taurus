// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {FixedPointMathLib} from "solmate/src/utils/FixedPointMathLib.sol";
import {SafeTransferLib, ERC20} from "solmate/src/utils/SafeTransferLib.sol";
import {LaunchToken} from "./LaunchToken.sol";
import {RuleHook} from "./RuleHook.sol";
import {RuleSchema} from "./RuleSchema.sol";
import {AuctionDeployer} from "./AuctionDeployer.sol";
import {OpeningAuction, IClearingVerifier} from "./OpeningAuction.sol";
import {ICircuits} from "./interfaces/ICircuits.sol";
import {ILaunchFactory} from "./interfaces/ILaunchFactory.sol";

/// Accepted limit: if the quote token's issuer pauses it or blacklists this contract or an auction, seed() cannot
/// move the proceeds, and there is no recovery path.
/// Creates the token and its pool and keeps the liquidity: nothing here can remove or move a position.
/// Rules must be circuits of one pinned TapeOut processor, so the netlist a buyer checks is what runs.
contract LaunchFactory is ILaunchFactory {
    using StateLibrary for IPoolManager;

    int24 internal constant TICK_SPACING = 60;
    uint256 internal constant Q96 = 1 << 96;

    IPoolManager public immutable poolManager;
    ICircuits public immutable processor;
    RuleHook public immutable hook;
    AuctionDeployer public immutable auctionDeployer;
    IClearingVerifier public immutable verifier;
    bytes32 public immutable proverKey; // openings are sealed to this key, whoever launches

    /// What a token can be priced in. The card says nothing about the quote, and a quote that refuses to leave
    /// the pool would stop every sell, so launchers cannot pick their own. The native coin always can be used.
    mapping(address => bool) public isQuote;

    Launch[] internal launches;

    error BadSupply();
    error BadRule();
    error NoAuction();
    error BadPrice();
    error BadSchedule();
    error BadQuote();
    error AlreadyOpen();
    error NotPoolManager();

    /// `hookSalt` must give the hook an address carrying its permission bits.
    constructor(
        IPoolManager poolManager_,
        ICircuits processor_,
        IClearingVerifier verifier_,
        AuctionDeployer auctionDeployer_,
        bytes32 proverKey_,
        address[] memory quotes,
        address protocol,
        uint256 protocolShareBps,
        bytes32 hookSalt
    ) {
        (poolManager, processor, verifier, auctionDeployer) = (poolManager_, processor_, verifier_, auctionDeployer_);
        require(proverKey_ != 0, "prover key");
        proverKey = proverKey_;
        isQuote[address(0)] = true;
        for (uint256 i = 0; i < quotes.length; i++) {
            isQuote[quotes[i]] = true;
        }
        hook = new RuleHook{salt: hookSalt}(poolManager_, processor_, protocol, protocolShareBps);
        uint160 flags = uint160(address(hook)) & 0x3fff;
        require(flags == (1 << 13 | 1 << 11 | 1 << 6 | 1 << 2), "hook address");
    }

    receive() external payable {}

    function getLaunch(uint256 id) external view returns (Launch memory) {
        return launches[id];
    }

    function count() external view returns (uint256) {
        return launches.length;
    }

    function launch(string calldata name, string calldata symbol, uint256 supply, uint256 circuitId, address quote, int24 startTick)
        external
        returns (uint256 id, address token)
    {
        (id, token) = _create(name, symbol, supply, circuitId, quote);
        _open(id, TickMath.getSqrtPriceAtTick(startTick));
        _addOneSided(_key(token, quote), token < quote, supply);
        emit Launched(id, token, msg.sender, address(0), circuitId, launches[id].netlistHash);
    }

    function launchWithAuction(
        string calldata name,
        string calldata symbol,
        uint256 supply,
        uint256 circuitId,
        address quote,
        AuctionParams calldata a
    ) external returns (uint256 id, address token, address auction) {
        uint256 forSale = a.supplyLots * a.lot;
        if (forSale >= supply) revert BadSupply(); // some supply has to be left for the pool
        _requireFairSchedule(a);
        _requireSeedable(supply, a);
        (id, token) = _create(name, symbol, supply, circuitId, quote);
        auction = address(
            auctionDeployer.deploy(
                OpeningAuction.Config(
                    token, quote, address(this), verifier, proverKey, a.lot, a.tick, a.supplyLots, a.reservePrice,
                    a.minDepositTicks, a.forfeitBps, a.commitEnd, a.proveEnd, a.revealEnd, a.voidAt
                )
            )
        );
        launches[id].auction = auction;
        SafeTransferLib.safeTransfer(ERC20(token), auction, forSale);
        emit Launched(id, token, msg.sender, auction, circuitId, launches[id].netlistHash);
    }

    /// The auction's own limits, checked before anything is created: bidders get time to reveal and to have the
    /// result proved, and a stalled auction cannot cost them much.
    function _requireFairSchedule(AuctionParams calldata a) private pure {
        if (
            a.proveEnd < a.commitEnd + 10 minutes || a.proveEnd > a.commitEnd + 1 days || a.revealEnd < a.proveEnd + 1 days
                || a.voidAt < a.revealEnd + 1 days || a.forfeitBps < 500 || a.forfeitBps > 1000
        ) revert BadSchedule();
    }

    /// seed() must succeed for every price the auction can reach, or the proceeds are stuck in it. So the price
    /// has to fit the pool's range and the liquidity it implies has to stay under the pool's per-tick cap.
    function _requireSeedable(uint256 supply, AuctionParams calldata a) private pure {
        uint256 low = a.reservePrice * a.tick; // quote per lot
        uint256 high = 4095 * a.tick; // the auction's prices are 12 bits
        // 2^25 ticks is more than every deposit of a full auction
        if (a.lot >= 1 << 128 || a.tick >= 1 << 101 || low > high || high >= a.lot << 64 || a.lot >= low << 64) {
            revert BadPrice();
        }
        uint256 sqrtLow = FixedPointMathLib.sqrt(FullMath.mulDiv(low, 1 << 192, a.lot));
        uint256 sqrtHigh = FixedPointMathLib.sqrt(FullMath.mulDiv(high, 1 << 192, a.lot));
        if (FullMath.mulDiv(supply, sqrtHigh, Q96) > 1 << 111 || FullMath.mulDiv(a.tick << 25, Q96, sqrtLow) > 1 << 111) {
            revert BadPrice();
        }
    }

    function seed(uint256 id) external {
        Launch storage l = launches[id];
        if (l.auction == address(0)) revert NoAuction();
        if (l.poolId != 0) revert AlreadyOpen();
        OpeningAuction auction = OpeningAuction(payable(l.auction));
        // many launches share a quote currency, so only what this auction sends counts
        uint256 before = _balance(l.quote);
        auction.withdraw(); // reverts until the auction is settled or void
        uint160 sqrtPrice = _openingPrice(auction, l.token < l.quote);
        _open(id, sqrtPrice);
        _lock(_key(l.token, l.quote), sqrtPrice, l.token, l.quote, before);
    }

    function _openingPrice(OpeningAuction auction, bool tokenIs0) private view returns (uint160) {
        OpeningAuction.Config memory c = auction.getConfig();
        uint256 price = auction.clearingPrice(); // 0 when void or nothing sold: open at the reserve
        uint256 quotePerLot = (price == 0 ? c.reservePrice : price) * c.tick;
        (uint256 num, uint256 den) = tokenIs0 ? (quotePerLot, c.lot) : (c.lot, quotePerLot);
        return uint160(FixedPointMathLib.sqrt(FullMath.mulDiv(num, 1 << 192, den)));
    }

    /// Locks every token of this launch and the quote received above `quoteBefore`.
    function _lock(PoolKey memory key, uint160 sqrtPrice, address token, address quote, uint256 quoteBefore) private {
        bool tokenIs0 = token < quote;
        (uint256 t, uint256 q) = (_balance(token), _balance(quote) - quoteBefore);
        _addBoth(key, sqrtPrice, tokenIs0 ? t : q, tokenIs0 ? q : t);
        // what the full-range position could not pair is locked on its own side of the price
        (t, q) = (_balance(token), _balance(quote) - quoteBefore);
        _addOneSided(key, true, tokenIs0 ? t : q);
        _addOneSided(key, false, tokenIs0 ? q : t);
    }

    function _create(string calldata name, string calldata symbol, uint256 supply, uint256 circuitId, address quote)
        internal
        returns (uint256 id, address token)
    {
        if (supply == 0 || supply > uint128(type(int128).max)) revert BadSupply();
        if (!isQuote[quote]) revert BadQuote();
        // The same bytes wire up differently under another input count, so a circuit declared with anything but the
        // schema's shape would not be the rule a buyer checks. The hook keeps one byte of state.
        // The size limit keeps a swap's gas well inside a block.
        (uint32 nIn, uint32 nOut, uint32 nState, uint32 gates) = processor.circuitInfo(circuitId);
        if (nIn != 18 || nOut != 4 || nState > 8 || gates > 4096) revert BadRule();
        bytes32 netlistHash = sha256(processor.netlist(circuitId));
        token = address(new LaunchToken(name, symbol, supply, address(this)));
        id = launches.length;
        launches.push(Launch(token, quote, msg.sender, address(0), circuitId, netlistHash, 0));
    }

    function _key(address token, address quote) internal view returns (PoolKey memory) {
        (address a, address b) = token < quote ? (token, quote) : (quote, token);
        return PoolKey(Currency.wrap(a), Currency.wrap(b), 0, TICK_SPACING, IHooks(address(hook)));
    }

    function _open(uint256 id, uint160 sqrtPrice) internal {
        Launch storage l = launches[id];
        PoolKey memory key = _key(l.token, l.quote);
        PoolId poolId = key.toId();
        l.poolId = PoolId.unwrap(poolId);
        hook.register(poolId, l.circuitId, LaunchToken(l.token).totalSupply(), l.launcher, l.token < l.quote);
        poolManager.initialize(key, sqrtPrice);
        emit PoolOpened(id, l.poolId, sqrtPrice);
    }

    // ---- liquidity: add only ----

    function _addBoth(PoolKey memory key, uint160 sqrtPrice, uint256 amount0, uint256 amount1) internal {
        int24 lower = TickMath.minUsableTick(TICK_SPACING);
        int24 upper = TickMath.maxUsableTick(TICK_SPACING);
        uint256 l0 = _liquidity0(sqrtPrice, TickMath.getSqrtPriceAtTick(upper), amount0);
        uint256 l1 = _liquidity1(TickMath.getSqrtPriceAtTick(lower), sqrtPrice, amount1);
        _add(key, lower, upper, l0 < l1 ? l0 : l1);
    }

    /// A position holding only one currency: currency0 sits above the price, currency1 below it.
    function _addOneSided(PoolKey memory key, bool isCurrency0, uint256 amount) internal {
        (uint160 sqrtPrice,,,) = poolManager.getSlot0(key.toId());
        int24 tick = TickMath.getTickAtSqrtPrice(sqrtPrice);
        int24 edge = tick / TICK_SPACING * TICK_SPACING;
        if (edge > tick) edge -= TICK_SPACING; // round down, also below zero
        if (isCurrency0 && TickMath.getSqrtPriceAtTick(edge) < sqrtPrice) edge += TICK_SPACING;
        int24 lower = isCurrency0 ? edge : TickMath.minUsableTick(TICK_SPACING);
        int24 upper = isCurrency0 ? TickMath.maxUsableTick(TICK_SPACING) : edge;
        uint160 sa = TickMath.getSqrtPriceAtTick(lower);
        uint160 sb = TickMath.getSqrtPriceAtTick(upper);
        _add(key, lower, upper, isCurrency0 ? _liquidity0(sa, sb, amount) : _liquidity1(sa, sb, amount));
    }

    // one unit is held back because the pool rounds the amount owed up
    function _liquidity0(uint160 sa, uint160 sb, uint256 amount) private pure returns (uint256) {
        return amount < 2 ? 0 : FullMath.mulDiv(amount - 1, FullMath.mulDiv(sa, sb, Q96), sb - sa);
    }

    function _liquidity1(uint160 sa, uint160 sb, uint256 amount) private pure returns (uint256) {
        return amount < 2 ? 0 : FullMath.mulDiv(amount - 1, Q96, sb - sa);
    }

    function _add(PoolKey memory key, int24 lower, int24 upper, uint256 liquidity) private {
        if (liquidity == 0) return;
        poolManager.unlock(abi.encode(key, ModifyLiquidityParams(lower, upper, int256(liquidity), 0)));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        (PoolKey memory key, ModifyLiquidityParams memory params) = abi.decode(data, (PoolKey, ModifyLiquidityParams));
        (BalanceDelta delta,) = poolManager.modifyLiquidity(key, params, "");
        _pay(key.currency0, delta.amount0());
        _pay(key.currency1, delta.amount1());
        return "";
    }

    function _pay(Currency currency, int128 delta) private {
        if (delta >= 0) return;
        uint256 amount = uint256(-int256(delta));
        if (Currency.unwrap(currency) == address(0)) {
            poolManager.settle{value: amount}();
        } else {
            poolManager.sync(currency);
            SafeTransferLib.safeTransfer(ERC20(Currency.unwrap(currency)), address(poolManager), amount);
            poolManager.settle();
        }
    }

    function _balance(address currency) private view returns (uint256) {
        return currency == address(0) ? address(this).balance : ERC20(currency).balanceOf(address(this));
    }
}
