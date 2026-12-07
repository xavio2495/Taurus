// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console} from "forge-std/Script.sol";
import {LaunchBond} from "../src/LaunchBond.sol";
import {LaunchFactory} from "../src/LaunchFactory.sol";

/// env: DEPLOYER_KEY, FACTORY
contract DeployBond is Script {
    function run() external {
        LaunchFactory factory = LaunchFactory(payable(vm.envAddress("FACTORY")));
        vm.startBroadcast(vm.envUint("DEPLOYER_KEY"));
        LaunchBond bonds = new LaunchBond(factory, 1 days);
        vm.stopBroadcast();
        console.log("bond", address(bonds));
    }
}
