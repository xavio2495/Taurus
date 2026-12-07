// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams, ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {SafeCast} from "@uniswap/v4-core/src/libraries/SafeCast.sol";
import {RuleSchema} from "./RuleSchema.sol";
import {ICircuits} from "./interfaces/ICircuits.sol";

/// One immutable hook for every launch. Each swap is turned into the schema's bits, the pool's rule circuit
/// decides, and the fee it picks is taken from the other side of the trade.
/// Only the factory adds liquidity: otherwise a position in a narrow range trades as a maker, past rule and fee.
/// The rule runs after the swap so it sees the exact token amount moved; a denial reverts the whole swap.
contract RuleHook {
    struct Pool {
        uint256 circuitId;
        uint256 supply;
        uint256 volume; // token units moved by all earlier swaps
        address launcher;
        uint64 openedAt;
        uint8 state; // the circuit's LATCH bits
        bool tokenIs0;
    }

    IPoolManager public immutable poolManager;
    ICircuits public immutable processor;
    address public immutable factory;
    address public immutable protocol;
    uint256 public immutable protocolShareBps;

    mapping(PoolId => Pool) public pools;
    mapping(address => mapping(Currency => uint256)) public owed;

    event Ruled(PoolId indexed id, uint24 features, uint8 state, uint256 feeBps, uint256 fee);

    error NotPoolManager();
    error NotFactory();
    error RuleDenied(uint8 reason, uint24 features, uint8 state);

    constructor(IPoolManager poolManager_, ICircuits processor_, address protocol_, uint256 protocolShareBps_) {
        require(protocolShareBps_ <= 10_000);
        (poolManager, processor, factory) = (poolManager_, processor_, msg.sender);
        (protocol, protocolShareBps) = (protocol_, protocolShareBps_);
    }

    modifier onlyPoolManager() {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        _;
    }

    function feeBps(uint8 tier) public pure returns (uint256) {
        return [uint256(0), 25, 50, 100, 200, 300, 1000, 9000][tier];
    }

    /// Called by the factory just before it initializes the pool.
    function register(PoolId id, uint256 circuitId, uint256 supply, address launcher, bool tokenIs0) external {
        if (msg.sender != factory) revert NotFactory();
        pools[id] = Pool(circuitId, supply, 0, launcher, uint64(block.timestamp), 0, tokenIs0);
    }

    function beforeInitialize(address sender, PoolKey calldata, uint160) external view onlyPoolManager returns (bytes4) {
        if (sender != factory) revert NotFactory();
        return this.beforeInitialize.selector;
    }

    function beforeAddLiquidity(address sender, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        external
        view
        onlyPoolManager
        returns (bytes4)
    {
        if (sender != factory) revert NotFactory();
        return this.beforeAddLiquidity.selector;
    }

    function afterSwap(address, PoolKey calldata key, SwapParams calldata params, BalanceDelta delta, bytes calldata)
        external
        onlyPoolManager
        returns (bytes4, int128)
    {
        PoolId id = key.toId();
        (uint24 features, uint8 tier) = _rule(pools[id], delta);
        uint256 fee = _charge(pools[id].launcher, key, params, delta, feeBps(tier));
        emit Ruled(id, features, pools[id].state, feeBps(tier), fee);
        return (this.afterSwap.selector, SafeCast.toInt128(fee));
    }

    /// Runs the circuit on this swap, reverts if it is denied, and advances the pool's state.
    function _rule(Pool storage p, BalanceDelta delta) private returns (uint24 features, uint8 tier) {
        int128 moved = p.tokenIs0 ? delta.amount0() : delta.amount1();
        uint256 amount = _abs(moved);
        features = RuleSchema.encode(moved < 0, amount, block.timestamp - p.openedAt, p.volume, p.supply);
        (bytes memory next, bytes memory out) = processor.step(
            p.circuitId, abi.encodePacked(p.state), abi.encodePacked(uint8(features), uint8(features >> 8), uint8(features >> 16))
        );
        tier = (uint8(out[0]) >> 1) & 7;
        if (uint8(out[0]) & 1 == 0) revert RuleDenied(tier, features, p.state);
        p.state = next.length == 0 ? 0 : uint8(next[0]);
        p.volume += amount;
    }

    function _charge(address launcher, PoolKey calldata key, SwapParams calldata params, BalanceDelta delta, uint256 bps)
        private
        returns (uint256 fee)
    {
        // the unspecified side is the one whose amount the swap computed
        bool unspecifiedIs0 = (params.amountSpecified < 0) != params.zeroForOne;
        Currency currency = unspecifiedIs0 ? key.currency0 : key.currency1;
        // Exact input: the fee comes out of what the swap pays out. Exact output: it is added to what goes in, and
        // grossed up so that it is the same share of the total.
        uint256 base = params.amountSpecified < 0 ? 10_000 : 10_000 - bps;
        fee = _abs(unspecifiedIs0 ? delta.amount0() : delta.amount1()) * bps / base;
        if (fee != 0) {
            // claims, not transfers: a recipient can never make a swap revert
            uint256 cut = fee * protocolShareBps / 10_000;
            owed[protocol][currency] += cut;
            owed[launcher][currency] += fee - cut;
            poolManager.mint(address(this), currency.toId(), fee);
        }
    }

    function claim(Currency currency) external {
        uint256 amount = owed[msg.sender][currency];
        owed[msg.sender][currency] = 0;
        poolManager.unlock(abi.encode(currency, msg.sender, amount));
    }

    function unlockCallback(bytes calldata data) external onlyPoolManager returns (bytes memory) {
        (Currency currency, address to, uint256 amount) = abi.decode(data, (Currency, address, uint256));
        poolManager.burn(address(this), currency.toId(), amount);
        poolManager.take(currency, to, amount);
        return "";
    }

    function _abs(int128 x) private pure returns (uint256) {
        return uint256(x < 0 ? -int256(x) : int256(x));
    }
}
