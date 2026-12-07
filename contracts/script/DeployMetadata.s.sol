// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console} from "forge-std/Script.sol";
import {TokenMetadata} from "../src/TokenMetadata.sol";
import {LaunchFactory} from "../src/LaunchFactory.sol";

/// env: DEPLOYER_KEY, FACTORY
contract DeployMetadata is Script {
    function run() external {
        LaunchFactory factory = LaunchFactory(payable(vm.envAddress("FACTORY")));
        vm.startBroadcast(vm.envUint("DEPLOYER_KEY"));
        TokenMetadata meta = new TokenMetadata(factory);
        vm.stopBroadcast();
        console.log("metadata", address(meta));
    }
}
