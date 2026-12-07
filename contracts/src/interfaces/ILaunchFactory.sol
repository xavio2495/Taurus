// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// The factory is the `seller` of every auction it creates: it holds the liquidity share of the supply,
/// collects proceeds and unsold tokens with `auction.withdraw()`, and locks them in the pool.
interface ILaunchFactory {
    struct Launch {
        address token;
        address quote; // address(0) = native coin
        address launcher;
        address auction; // address(0) = no opening auction
        uint256 circuitId; // on the factory's processor
        bytes32 netlistHash; // sha256 of the netlist bytes
        bytes32 poolId; // zero until the pool is open
    }

    /// The verifier and the prover key are the factory's: a launcher choosing the key could read every bid.
    struct AuctionParams {
        uint256 lot;
        uint256 tick;
        uint256 supplyLots;
        uint256 reservePrice;
        uint256 minDepositTicks;
        uint256 forfeitBps;
        uint256 commitEnd;
        uint256 proveEnd;
        uint256 revealEnd;
        uint256 voidAt;
    }

    event Launched(uint256 indexed id, address indexed token, address indexed launcher, address auction, uint256 circuitId, bytes32 netlistHash);
    event PoolOpened(uint256 indexed id, bytes32 poolId, uint160 sqrtPriceX96);

    /// Token and pool in one transaction; the whole supply is locked as liquidity from `startTick`.
    function launch(string calldata name, string calldata symbol, uint256 supply, uint256 circuitId, address quote, int24 startTick)
        external
        returns (uint256 id, address token);

    /// Token plus a funded sealed auction of `supplyLots * lot`; the rest of the supply waits for the pool.
    function launchWithAuction(string calldata name, string calldata symbol, uint256 supply, uint256 circuitId, address quote, AuctionParams calldata params)
        external
        returns (uint256 id, address token, address auction);

    /// Anyone, once the auction is settled or voided: opens the pool at the clearing price.
    function seed(uint256 id) external;

    function getLaunch(uint256 id) external view returns (Launch memory);
}
