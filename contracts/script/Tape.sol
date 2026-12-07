// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Script.sol";
import {Processor} from "../infra/Processor.sol";

abstract contract Tape is Script {
    uint256 constant PART = 24_000;

    // tapes out netlists/<name>.hex, in parts when it is too large for one transaction
    function _tape(Processor processor, string memory name, uint32 nIn, uint32 nOut) internal returns (uint256) {
        bytes memory net = vm.parseBytes(vm.readFile(string.concat("netlists/", name, ".hex")));
        if (net.length <= PART) return processor.tapeout(net, nIn, nOut);
        for (uint256 p; p < net.length; p += PART) {
            bytes memory part = new bytes(net.length - p < PART ? net.length - p : PART);
            for (uint256 i; i < part.length; i++) {
                part[i] = net[p + i];
            }
            processor.stage(part);
        }
        return processor.tapeoutStaged(nIn, nOut);
    }
}
