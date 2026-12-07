// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {ForAll} from "../src/ForAll.sol";
import {ICircuits} from "../src/interfaces/ICircuits.sol";

/// env: DEPLOYER_KEY, PROCESSOR
contract DeployForAll is Script {
    function run() external {
        vm.startBroadcast(vm.envUint("DEPLOYER_KEY"));
        ForAll forAll = new ForAll(ICircuits(vm.envAddress("PROCESSOR")));
        vm.stopBroadcast();
        console.log("forAll", address(forAll));
    }
}
