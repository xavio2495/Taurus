// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ForAll} from "../src/ForAll.sol";
import {ICircuits} from "../src/interfaces/ICircuits.sol";
import {Processor} from "../infra/Processor.sol";

/// exposes the evaluator, to hold it to the processor's own step lane by lane
contract Lanes is ForAll {
    constructor(ICircuits p) ForAll(p) {}

    function outputs(uint256 circuitId, uint8 state, uint256 chunk) external view returns (uint256[4] memory out, uint256[8] memory next) {
        (,, uint32 nState,) = processor.circuitInfo(circuitId);
        Run memory r = _load(processor.netlist(circuitId), nState);
        for (uint256 k = 0; k < nState; k++) {
            r.sig[r.latchAt[k]] = (state >> k) & 1 == 1 ? type(uint256).max : 0;
        }
        for (uint256 i = 8; i < N_IN; i++) {
            r.sig[2 + i] = (chunk >> (i - 8)) & 1 == 1 ? type(uint256).max : 0;
        }
        _eval(r.gates);
        for (uint256 j = 0; j < 4; j++) {
            out[j] = r.sig[r.signals - 4 + j];
        }
        for (uint256 k = 0; k < nState; k++) {
            next[k] = r.sig[r.latchD[k]];
        }
    }
}

contract ForAllTest is Test {
    Processor processor;
    ForAll forAll;
    Lanes lanes;
    uint256[4] ids; // honest, flat 1%, no fee, trap

    function setUp() public virtual {
        processor = new Processor();
        string memory json = vm.readFile("test/fixtures/rules.json");
        string[4] memory keys = [".honest", ".flat1", ".free", ".trap"];
        for (uint256 i = 0; i < 4; i++) {
            ids[i] = processor.tapeout(vm.parseJsonBytes(json, keys[i]), 18, 4);
        }
        _deploy();
    }

    function _deploy() internal {
        forAll = new ForAll(ICircuits(address(processor)));
        lanes = new Lanes(ICircuits(address(processor)));
    }

    /// any input, any state, any of the four rules: the same outputs and next state as the processor's step
    function testFuzz_evaluatorMatchesStep(uint8 which, uint8 state, uint24 x) public view {
        uint256 id = ids[which % 4];
        (,, uint32 nState,) = processor.circuitInfo(id);
        state = uint8(state % (1 << nState));
        x = uint24(x % (1 << 18));
        (uint256[4] memory out, uint256[8] memory next) = lanes.outputs(id, state, x >> 8);
        (bytes memory s, bytes memory y) =
            processor.step(id, abi.encodePacked(state), abi.encodePacked(uint8(x), uint8(x >> 8), uint8(x >> 16)));
        uint256 lane = x & 255;
        for (uint256 j = 0; j < 4; j++) {
            assertEq((out[j] >> lane) & 1, (uint8(y[0]) >> j) & 1, "output");
        }
        for (uint256 k = 0; k < nState; k++) {
            assertEq((next[k] >> lane) & 1, (uint8(s[0]) >> k) & 1, "state");
        }
    }

    // tiers: 0,25,50,100,200,300,1000,9000 bps
    function test_honestPerState() public {
        uint256 before = gasleft();
        (uint8 holds, uint8 maxTier, uint8[] memory minTier) = forAll.verifyState(ids[0], 0, 5, 33);
        emit log_named_uint("gas, one state of the honest rule", before - gasleft());
        assertLt(before - gasleft(), 50_000_000);
        assertEq(holds, 11);
        assertEq(maxTier, 6);
        assertEq(minTier[0], 6); // 3% while nothing has opened
        assertEq(minTier[1], 5);
        assertEq(minTier[2], 0); // no swap leads to a state out of order
        (holds,,) = forAll.verifyState(ids[0], 0, 4, 34); // at most 2%, and buys to bucket 34: both false at launch
        assertEq(holds, 1);
    }

    function test_trapChargesMoreLater() public view {
        (, , uint8[] memory fromStart) = forAll.verifyState(ids[3], 0, 7, 33);
        (, uint8 maxThere,) = forAll.verifyState(ids[3], 3, 7, 33);
        assertEq(maxThere, 8); // 90% from a state a 3% swap can lead to
        assertEq(fromStart[3], 4);
    }
}
