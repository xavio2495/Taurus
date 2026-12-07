// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console} from "forge-std/Script.sol";
import {LaunchBond} from "../src/LaunchBond.sol";

/// "The fee never rises" is bonded on both tokens. The trap's bond is taken with the checker's counterexample;
/// the same inputs are committed against the honest token's bond, to show they take nothing.
/// env: DEPLOYER_KEY, BOND, HONEST_LAUNCH, TRAP_LAUNCH, STATE, X, Y
contract BondJourney is Script {
    uint256 constant AMOUNT = 0.001 ether;

    function run() external {
        uint256 key = vm.envUint("DEPLOYER_KEY");
        LaunchBond bonds = LaunchBond(vm.envAddress("BOND"));
        (uint8 state, uint24 x, uint24 y) = (uint8(vm.envUint("STATE")), uint24(vm.envUint("X")), uint24(vm.envUint("Y")));
        address me = vm.addr(key);

        vm.startBroadcast(key);
        uint256 trap = bonds.post{value: AMOUNT}(
            vm.envUint("TRAP_LAUNCH"), LaunchBond.Kind.FeeNeverRises, 0, address(0), AMOUNT
        );
        uint256 honest = bonds.post{value: AMOUNT}(
            vm.envUint("HONEST_LAUNCH"), LaunchBond.Kind.FeeNeverRises, 0, address(0), AMOUNT
        );
        bonds.commit(keccak256(abi.encode(me, trap, state, x, y, bytes32("journey"))));
        bonds.commit(keccak256(abi.encode(me, honest, state, x, y, bytes32("journey"))));
        vm.roll(block.number + 1); // only moves the simulation: on chain the next transaction is in a later block
        bonds.refute(trap, state, x, y, "journey");
        vm.stopBroadcast();

        console.log("honestClaim", honest);
        console.log("sender", me);
    }
}
