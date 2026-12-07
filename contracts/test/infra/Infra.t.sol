// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import {Processor} from "../../infra/Processor.sol";
import {RelayHub} from "../../infra/RelayHub.sol";

contract InfraTest is Test {
    function test_processorRejectsBadNetlists() public {
        Processor p = new Processor();
        vm.expectRevert(bytes("no circuit"));
        p.netlist(1);
        vm.expectRevert(bytes("bad opcode"));
        p.tapeout(hex"02", 0, 1);
        vm.expectRevert(bytes("NAND: future signal"));
        p.tapeout(hex"00000002000000", 0, 1);
        vm.expectRevert(bytes("LATCH d out of range"));
        p.tapeout(hex"01000003", 0, 1);
        vm.expectRevert(bytes("truncated record"));
        p.tapeout(hex"010000", 0, 1);
        vm.expectRevert(bytes("too few signals for outputs"));
        p.tapeout(hex"00000000000000", 0, 2);
        assertEq(p.tapeout(hex"00000002000002", 1, 1), 1);
        assertEq(p.eval(1, hex"00"), hex"01");
        assertEq(p.eval(1, hex"01"), hex"00");
    }

    function test_stagedTapeout() public {
        Processor p = new Processor();
        p.stage(hex"000000");
        p.stage(hex"02000002");
        assertEq(p.tapeoutStaged(1, 1), 1);
        assertEq(p.netlist(1), hex"00000002000002");
        vm.expectRevert(bytes("too few signals for outputs"));
        p.tapeoutStaged(1, 1); // the parts were consumed
    }

    function test_relayHub() public {
        RelayHub hub = new RelayHub();
        bytes32 to = bytes32((uint256(1952) << 160) | 0xbeef);
        vm.expectRevert(RelayHub.BadEndpoint.selector);
        hub.send(address(0), 0, bytes32(uint256(0xbeef)), 0, "x");
        vm.expectRevert(RelayHub.EmptyPayload.selector);
        hub.send(address(0), 0, to, 0, "");
        vm.expectRevert(abi.encodeWithSelector(RelayHub.PayloadTooLarge.selector, 16001, 16000));
        hub.send(address(0), 0, to, 0, new bytes(16001));
        assertEq(hub.send(address(0), 0, to, bytes32("ref"), "x"), 0);
        assertEq(hub.inboxCount(to), 1);
        RelayHub.Entry[] memory page = hub.inboxPage(to, 0, 500);
        assertEq(page.length, 1);
        assertEq(page[0].from, address(this));
        assertEq(page[0].digest, keccak256(abi.encodePacked(bytes32("ref"), keccak256("x"))));
        assertEq(hub.inboxPage(to, 1, 1).length, 0);
        assertEq(RelayHub.send.selector, bytes4(0xa181b579));
        assertEq(RelayHub.Sent.selector, 0xd75bb8082dd3ae8bb88682115ee1412a8e8051cc81d0e4c01dc3b06c0cf61020);
    }

    function test_gas() public {
        if (!vm.exists("netlists/clearing.hex")) return vm.skip(true, "run: node script/netlists.mjs");
        Processor p = new Processor();
        bytes memory net = vm.parseBytes(vm.readFile("netlists/clearing.hex"));
        uint256 g = gasleft();
        p.tapeout(net, 360, 156);
        emit log_named_uint("tapeout clearing gas", g - gasleft());
        g = gasleft();
        p.eval(1, new bytes(45));
        emit log_named_uint("eval clearing gas", g - gasleft());
        net = vm.parseBytes(vm.readFile("netlists/honest.hex"));
        p.tapeout(net, 18, 4);
        g = gasleft();
        p.step(2, hex"00", hex"000000");
        emit log_named_uint("step honest gas", g - gasleft());
    }
}
