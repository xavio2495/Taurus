// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {Processor} from "../infra/Processor.sol";

/// Tapes out one rule netlist (netlists/<NAME>.hex, schema shape) on the testnet processor.
/// env: DEPLOYER_KEY, PROCESSOR, NAME
contract TapeOut is Script {
    function run() external {
        Processor processor = Processor(vm.envAddress("PROCESSOR"));
        bytes memory net = vm.parseBytes(vm.readFile(string.concat("netlists/", vm.envString("NAME"), ".hex")));
        vm.startBroadcast(vm.envUint("DEPLOYER_KEY"));
        uint256 id = processor.tapeout(net, 18, 4);
        vm.stopBroadcast();
        console.log("circuit", id);
    }
}
