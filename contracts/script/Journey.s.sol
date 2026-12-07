// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console} from "forge-std/Script.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {LaunchFactory} from "../src/LaunchFactory.sol";
import {LaunchToken} from "../src/LaunchToken.sol";

/// Launches a token under the honest rule and one under the trap rule, then buys and sells the honest one.
/// env: DEPLOYER_KEY, FACTORY, ROUTER, HONEST_ID, TRAP_ID
contract Journey is Script {
    uint256 constant SUPPLY = 1e27;
    uint256 constant SPEND = 0.0001 ether;

    function run() external {
        uint256 key = vm.envUint("DEPLOYER_KEY");
        LaunchFactory factory = LaunchFactory(payable(vm.envAddress("FACTORY")));
        PoolSwapTest router = PoolSwapTest(vm.envAddress("ROUTER"));

        vm.startBroadcast(key);
        (uint256 honest, address token) =
            factory.launch("Taurus Honest", "HONEST", SUPPLY, vm.envUint("HONEST_ID"), address(0), 138_180);
        (uint256 trap,) = factory.launch("Taurus Trap", "TRAP", SUPPLY, vm.envUint("TRAP_ID"), address(0), 138_180);

        PoolKey memory pool = PoolKey(Currency.wrap(address(0)), Currency.wrap(token), 0, 60, IHooks(address(factory.hook())));
        PoolSwapTest.TestSettings memory settings = PoolSwapTest.TestSettings(false, false);
        router.swap{value: SPEND}(pool, SwapParams(true, -int256(SPEND), TickMath.MIN_SQRT_PRICE + 1), settings, "");
        // sell half: the buy's fee phase, and so the exact amount received, depends on the block it lands in
        uint256 half = LaunchToken(token).balanceOf(vm.addr(key)) / 2;
        LaunchToken(token).approve(address(router), half);
        router.swap(pool, SwapParams(false, -int256(half), TickMath.MAX_SQRT_PRICE - 1), settings, "");
        vm.stopBroadcast();

        console.log("honest", honest, token);
        console.log("trap", trap);
    }
}
