// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {SafeTransferLib, ERC20} from "solmate/src/utils/SafeTransferLib.sol";
import {LaunchFactory} from "./LaunchFactory.sol";
import {RuleHook} from "./RuleHook.sol";
import {ICircuits} from "./interfaces/ICircuits.sol";

/// A launcher puts money behind a sentence of the card. One input that breaks the sentence, run on the very
/// circuit the hook runs, takes the money: half to whoever shows it, half burned, so that a launcher who
/// refutes their own false claim still loses. The sentences are fixed here, so no claim can be rigged.
contract LaunchBond {
    enum Kind {
        AlwaysSell, // no sell is ever denied
        MaxFee, // no allowed swap pays more than `param` basis points
        FeeNeverRises, // after an allowed swap, no later one pays more
        FreeBuy // no buy in amount bucket `param` or below is ever denied
    }

    struct Claim {
        address launcher;
        uint64 end;
        bool closed;
        Kind kind;
        uint16 param;
        address currency; // address(0) = native coin
        uint256 amount;
        uint256 launchId;
    }

    address public constant BURN = 0x000000000000000000000000000000000000dEaD;

    LaunchFactory public immutable factory;
    ICircuits public immutable processor;
    RuleHook public immutable hook;
    uint256 public immutable window;

    Claim[] internal claims;
    mapping(uint256 => uint256[]) internal ofLaunch;
    /// states a pool of this circuit can actually get into; 0 always can
    mapping(uint256 => mapping(uint8 => bool)) internal reached;
    mapping(bytes32 => uint256) public committedAt;

    event Bonded(uint256 indexed claimId, uint256 indexed launchId, Kind kind, uint16 param, address currency, uint256 amount, uint256 end);
    event Reached(uint256 indexed circuitId, uint8 state);
    event Refuted(uint256 indexed claimId, address indexed refuter, uint8 state, uint24 x, uint24 y, uint256 burned);
    event Released(uint256 indexed claimId);

    error NotLauncher();
    error BadBond();
    error Closed();
    error WindowOpen();
    error Unreachable();
    error NotCommitted();
    error NotACounterexample();

    constructor(LaunchFactory factory_, uint256 window_) {
        // has to outlast X Layer's 12 hour forced inclusion, or a censored refutation could miss it
        require(window_ > 12 hours, "window");
        (factory, processor, hook, window) = (factory_, factory_.processor(), factory_.hook(), window_);
    }

    function getClaim(uint256 id) external view returns (Claim memory) {
        return claims[id];
    }

    function claimsOf(uint256 launchId) external view returns (uint256[] memory) {
        return ofLaunch[launchId];
    }

    function isReached(uint256 circuitId, uint8 state) public view returns (bool) {
        return state == 0 || reached[circuitId][state];
    }

    function post(uint256 launchId, Kind kind, uint16 param, address currency, uint256 amount) external payable returns (uint256 id) {
        if (msg.sender != factory.getLaunch(launchId).launcher) revert NotLauncher();
        // a bond in a launcher's own token could refuse to pay whoever refutes it
        if (!factory.isQuote(currency)) revert BadBond();
        if (currency == address(0)) {
            if (msg.value != amount) revert BadBond();
        } else {
            if (msg.value != 0) revert BadBond();
            uint256 before = ERC20(currency).balanceOf(address(this));
            SafeTransferLib.safeTransferFrom(ERC20(currency), msg.sender, address(this), amount);
            amount = ERC20(currency).balanceOf(address(this)) - before;
        }
        if (amount == 0) revert BadBond();
        id = claims.length;
        uint64 end = uint64(block.timestamp + window);
        claims.push(Claim(msg.sender, end, false, kind, param, currency, amount, launchId));
        ofLaunch[launchId].push(id);
        emit Bonded(id, launchId, kind, param, currency, amount, end);
    }

    /// Records that the allowed swap `x` leads from a reached state to another.
    function reach(uint256 circuitId, uint8 from, uint24 x) external returns (uint8 next) {
        if (!isReached(circuitId, from)) revert Unreachable();
        bool allowed;
        (next, allowed,) = _step(circuitId, from, x);
        if (!allowed) revert Unreachable();
        reached[circuitId][next] = true;
        emit Reached(circuitId, next);
    }

    /// `hash` = keccak256(abi.encode(refuter, claimId, state, x, y, salt)). Stops a refutation being copied.
    function commit(bytes32 hash) external {
        if (committedAt[hash] == 0) committedAt[hash] = block.number;
    }

    /// `y` is only used by FeeNeverRises: the later swap that pays more than `x` did.
    function refute(uint256 claimId, uint8 state, uint24 x, uint24 y, bytes32 salt) external {
        Claim storage c = claims[claimId];
        if (c.closed || block.timestamp >= c.end) revert Closed();
        uint256 at = committedAt[keccak256(abi.encode(msg.sender, claimId, state, x, y, salt))];
        if (at == 0 || at >= block.number) revert NotCommitted();
        uint256 circuitId = factory.getLaunch(c.launchId).circuitId;
        if (!isReached(circuitId, state)) revert Unreachable();
        if (!_breaks(circuitId, c.kind, c.param, state, x, y)) revert NotACounterexample();
        c.closed = true;
        uint256 reward = c.amount / 2;
        emit Refuted(claimId, msg.sender, state, x, y, c.amount - reward);
        _pay(c.currency, BURN, c.amount - reward);
        _pay(c.currency, msg.sender, reward);
    }

    function release(uint256 claimId) external {
        Claim storage c = claims[claimId];
        if (c.closed) revert Closed();
        if (block.timestamp < c.end) revert WindowOpen();
        c.closed = true;
        emit Released(claimId);
        _pay(c.currency, c.launcher, c.amount);
    }

    function _breaks(uint256 circuitId, Kind kind, uint16 param, uint8 state, uint24 x, uint24 y) private view returns (bool) {
        (uint8 next, bool allowed, uint256 fee) = _step(circuitId, state, x);
        bool sell = x & 1 == 1;
        if (kind == Kind.AlwaysSell) return sell && !allowed;
        if (kind == Kind.MaxFee) return allowed && fee > param;
        if (kind == Kind.FreeBuy) return !sell && ((x >> 1) & 63) <= param && !allowed;
        if (!allowed) return false;
        (, bool laterAllowed, uint256 laterFee) = _step(circuitId, next, y);
        return laterAllowed && laterFee > fee;
    }

    function _step(uint256 circuitId, uint8 state, uint24 x) private view returns (uint8 next, bool allowed, uint256 fee) {
        require(x < 1 << 18, "input");
        (bytes memory s, bytes memory out) =
            processor.step(circuitId, abi.encodePacked(state), abi.encodePacked(uint8(x), uint8(x >> 8), uint8(x >> 16)));
        next = s.length == 0 ? 0 : uint8(s[0]);
        allowed = uint8(out[0]) & 1 == 1;
        fee = hook.feeBps((uint8(out[0]) >> 1) & 7);
    }

    function _pay(address currency, address to, uint256 amount) private {
        if (currency == address(0)) SafeTransferLib.safeTransferETH(to, amount);
        else SafeTransferLib.safeTransfer(ERC20(currency), to, amount);
    }
}
