// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Tape, console} from "./Tape.sol";
import {Processor} from "../infra/Processor.sol";

/// env: DEPLOYER_KEY, PROCESSOR. Run through script/retape-clearing.sh.
contract RetapeClearing is Tape {
    function run() external {
        require(block.chainid == 1952, "testnet only");
        vm.startBroadcast(vm.envUint("DEPLOYER_KEY"));
        uint256 id = _tape(Processor(vm.envAddress("PROCESSOR")), "clearing", 360, 156);
        vm.stopBroadcast();
        console.log("circuit", id);
    }
}
