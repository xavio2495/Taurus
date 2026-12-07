// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import {Processor} from "../../infra/Processor.sol";

interface ILive {
    function tapeout(bytes calldata, uint32, uint32) external payable returns (uint256);
    function TAPEOUT_FEE() external view returns (uint256);
    function transistors() external view returns (address);
}

/// Our processor against the live mainnet implementation, on a fork.
/// run: node script/netlists.mjs && FORK_RPC=https://rpc.xlayer.tech forge test --match-contract Conformance
contract ConformanceTest is Test {
    address constant LIVE = 0x0565EA48CA41Ae559d8d491dbb0a9ec945DB551b;
    // third-party processors: OnlyTestXLayer, TAPELIQUID, Cerebr, TapeOutSpace
    address[4] others = [
        0x839bdD6fa7A66416A609A735e11DE5411B98574e,
        0x69F663931209096037474d7C20402232E5C762cA,
        0xB04EB79D1A5EECaabAAfF7B77d7c27578EE693FF,
        0xF5c2bca1f38C6861F6d1303c0CbE840671ae4298
    ];
    Processor ours;
    bool forked;

    function setUp() public {
        string memory rpc = vm.envOr("FORK_RPC", string(""));
        if (bytes(rpc).length == 0) return;
        vm.createSelectFork(rpc);
        forked = true;
        ours = new Processor();
        // the live processor burns transistor tokens on tapeout; skip only that
        vm.mockCall(ILive(LIVE).transistors(), bytes4(keccak256("burnFrom(address,uint256,uint256)")), "");
        vm.deal(address(this), 10 ether);
    }

    function test_rules() public {
        _both("honest", 18, 4, 64);
        _both("trap", 18, 4, 64);
    }

    function test_clearing() public {
        _both("funding", 40, 1, 32);
        _both("clearing", 360, 140, 3);
    }

    /// circuits other people taped out on mainnet
    function test_existingCircuits() public {
        if (!forked) return vm.skip(true);
        uint256 matched;
        for (uint256 k; k < 4 * 30; k++) {
            address cpu = others[k % 4];
            uint256 id = 1 + k / 4;
            bytes memory net = Processor(cpu).netlist(id);
            (uint32 nIn, uint32 nOut,,) = Processor(cpu).circuitInfo(id);
            try ours.tapeout(net, nIn, nOut) returns (uint256 mine) {
                _compare(cpu, id, mine, 4);
                matched++;
            } catch Error(string memory reason) {
                assertEq(reason, "bad opcode"); // REF circuits, which we do not support
            }
        }
        emit log_named_uint("existing circuits matched", matched);
        assertGt(matched, 20);
    }

    function _both(string memory name, uint32 nIn, uint32 nOut, uint256 vectors) private {
        if (!forked) return vm.skip(true, "set FORK_RPC");
        if (!vm.exists(string.concat("netlists/", name, ".hex"))) return vm.skip(true, "run: node script/netlists.mjs");
        bytes memory net = vm.parseBytes(vm.readFile(string.concat("netlists/", name, ".hex")));
        uint256 live = ILive(LIVE).tapeout{value: ILive(LIVE).TAPEOUT_FEE()}(net, nIn, nOut);
        _compare(LIVE, live, ours.tapeout(net, nIn, nOut), vectors);
    }

    function _compare(address cpu, uint256 live, uint256 mine, uint256 vectors) private {
        assertEq(ours.netlist(mine), Processor(cpu).netlist(live), "netlist");
        (uint32 nIn, uint32 nOut, uint32 nState, uint32 gates) = Processor(cpu).circuitInfo(live);
        (bool ok, bytes memory info) = address(ours).staticcall(abi.encodeCall(Processor.circuitInfo, (mine)));
        assertTrue(ok);
        assertEq(info, abi.encode(nIn, nOut, nState, gates), "circuitInfo");
        for (uint256 v; v < vectors; v++) {
            // vector 0 is all zeros, vector 1 an empty (short) string, the rest random
            bytes memory x = v == 1 ? bytes("") : _random(v, (uint256(nIn) + 7) / 8, live);
            bytes memory s = v == 1 ? bytes("") : _random(v, (uint256(nState) + 7) / 8, ~live);
            _beat(cpu, live, mine, s, x);
            if (nState == 0) _eval(cpu, live, mine, x);
        }
        if (nState != 0) {
            vm.expectRevert(bytes("has latch: use step"));
            ours.eval(mine, "");
        }
    }

    function _eval(address cpu, uint256 live, uint256 mine, bytes memory x) private view {
        assertEq(ours.eval(mine, x), Processor(cpu).eval(live, x), "eval");
    }

    function _beat(address cpu, uint256 live, uint256 mine, bytes memory s, bytes memory x) private view {
        (bytes memory s1, bytes memory o1) = Processor(cpu).step(live, s, x);
        (bytes memory s2, bytes memory o2) = ours.step(mine, s, x);
        assertEq(o2, o1, "step outputs");
        assertEq(s2, s1, "step state");
    }

    function _random(uint256 v, uint256 len, uint256 salt) private pure returns (bytes memory r) {
        r = new bytes(len);
        if (v == 0) return r;
        for (uint256 i; i < len; i++) {
            r[i] = keccak256(abi.encode(v, i, salt))[0];
        }
    }
}
