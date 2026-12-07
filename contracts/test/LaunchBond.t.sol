// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {LaunchSetup} from "./Launch.t.sol";
import {LaunchBond} from "../src/LaunchBond.sol";
import {LaunchToken} from "../src/LaunchToken.sol";

contract LaunchBondTest is LaunchSetup {
    LaunchBond bonds;
    address constant REFUTER = address(0xbeef);
    uint256 constant BOND = 1 ether;
    // a dust buy at launch, and a large sell once the launch is old enough for the trap to open
    uint24 constant DUST_BUY = 0;
    uint24 constant TRAP_SELL = 0x53f;

    function setUp() public override {
        super.setUp();
        bonds = new LaunchBond(factory, 1 days);
        vm.deal(LAUNCHER, 100 ether);
        vm.startPrank(LAUNCHER);
        factory.launch("H", "H", SUPPLY, honest, address(0), START); // launch 0
        factory.launch("T", "T", SUPPLY, trap, address(0), START); // launch 1
        vm.stopPrank();
    }

    function _post(uint256 launchId, LaunchBond.Kind kind, uint16 param) internal returns (uint256) {
        vm.prank(LAUNCHER);
        return bonds.post{value: BOND}(launchId, kind, param, address(0), BOND);
    }

    function _commit(uint256 id, uint8 state, uint24 x, uint24 y) internal {
        vm.prank(REFUTER);
        bonds.commit(keccak256(abi.encode(REFUTER, id, state, x, y, bytes32("salt"))));
        vm.roll(block.number + 1);
    }

    function _refute(uint256 id, uint8 state, uint24 x, uint24 y) internal {
        vm.prank(REFUTER);
        bonds.refute(id, state, x, y, "salt");
    }

    function test_falseClaimsOnTheTrapPayTheRefuter() public {
        uint256 rises = _post(1, LaunchBond.Kind.FeeNeverRises, 0);
        uint256 maxFee = _post(1, LaunchBond.Kind.MaxFee, 300);
        _commit(rises, 0, DUST_BUY, TRAP_SELL);
        _refute(rises, 0, DUST_BUY, TRAP_SELL);
        _commit(maxFee, 0, TRAP_SELL, 0);
        _refute(maxFee, 0, TRAP_SELL, 0);
        assertEq(REFUTER.balance, BOND); // half of each
        assertTrue(bonds.getClaim(rises).closed);
        vm.expectRevert(LaunchBond.Closed.selector);
        _refute(rises, 0, DUST_BUY, TRAP_SELL);
    }

    function test_refutingOnesOwnFalseClaimStillLosesHalf() public {
        uint256 had = LAUNCHER.balance;
        uint256 burned = bonds.BURN().balance;
        uint256 id = _post(1, LaunchBond.Kind.FeeNeverRises, 0);
        vm.startPrank(LAUNCHER);
        bonds.commit(keccak256(abi.encode(LAUNCHER, id, uint8(0), DUST_BUY, TRAP_SELL, bytes32("salt"))));
        vm.roll(block.number + 1);
        vm.expectEmit(address(bonds));
        emit LaunchBond.Refuted(id, LAUNCHER, 0, DUST_BUY, TRAP_SELL, BOND / 2);
        bonds.refute(id, 0, DUST_BUY, TRAP_SELL, "salt");
        vm.stopPrank();
        assertEq(had - LAUNCHER.balance, BOND / 2);
        assertEq(bonds.BURN().balance - burned, BOND / 2);
        assertEq(address(bonds).balance, 0);
    }

    /// a refutation is two runs of the rule: measured on a 1,500 NAND one
    function test_refuteGasOnALargeRule() public {
        uint256 big = processor.tapeout(vm.parseJsonBytes(json, ".big"), 18, 4);
        vm.prank(LAUNCHER);
        (uint256 launchId,) = factory.launch("B", "B", SUPPLY, big, address(0), START);
        // false: the fee is 3% at launch and a claim of at most 2% breaks on any sell
        uint256 id = _post(launchId, LaunchBond.Kind.MaxFee, 200);
        _commit(id, 0, 1, 0);
        uint256 before = gasleft();
        _refute(id, 0, 1, 0);
        uint256 one = before - gasleft();
        uint256 two = _post(launchId, LaunchBond.Kind.FeeNeverRises, 0);
        _commit(two, 0, 1, 1);
        before = gasleft();
        vm.expectRevert(LaunchBond.NotACounterexample.selector);
        _refute(two, 0, 1, 1);
        emit log_named_uint("refute, one run", one);
        emit log_named_uint("refute, two runs", before - gasleft());
        assertLt(before - gasleft(), 16_777_216);
    }

    function test_buyClaimIsExact() public {
        uint256 held = _post(0, LaunchBond.Kind.FreeBuy, 33);
        uint256 tooBroad = _post(0, LaunchBond.Kind.FreeBuy, 34);
        uint24 x = 34 << 1;
        _commit(held, 0, x, 0);
        vm.expectRevert(LaunchBond.NotACounterexample.selector);
        _refute(held, 0, x, 0);
        _commit(tooBroad, 0, x, 0);
        _refute(tooBroad, 0, x, 0);
        assertEq(REFUTER.balance, BOND / 2);
    }

    /// every claim on the honest card, against random inputs in every reachable state
    function testFuzz_trueClaimsCannotBeRefuted(uint8 kind, uint8 phase, uint24 x, uint24 y) public {
        kind = uint8(bound(kind, 0, 3));
        x = uint24(bound(x, 0, (1 << 18) - 1));
        y = uint24(bound(y, 0, (1 << 18) - 1));
        uint16[4] memory param = [uint16(0), 300, 0, 33];
        uint8[4] memory states = [0, 1, 3, 7];
        uint8 state = states[phase % 4];
        // a phase opens at its age and volume buckets: (7, 34), (10, 37), (13, 39)
        bonds.reach(honest, 0, 1 | (7 << 7) | (34 << 12));
        bonds.reach(honest, 1, 1 | (10 << 7) | (37 << 12));
        bonds.reach(honest, 3, 1 | (13 << 7) | (39 << 12));
        uint256 id = _post(0, LaunchBond.Kind(kind), param[kind]);
        _commit(id, state, x, y);
        vm.expectRevert(LaunchBond.NotACounterexample.selector);
        _refute(id, state, x, y);
    }

    function test_onlyReachedStatesCount() public {
        uint256 id = _post(1, LaunchBond.Kind.FeeNeverRises, 0);
        _commit(id, 4, DUST_BUY, TRAP_SELL);
        vm.expectRevert(LaunchBond.Unreachable.selector);
        _refute(id, 4, DUST_BUY, TRAP_SELL);
        vm.expectRevert(LaunchBond.Unreachable.selector);
        bonds.reach(trap, 4, 1);
        vm.expectRevert(LaunchBond.Unreachable.selector);
        bonds.reach(trap, 0, 34 << 1); // a denied swap moves nothing
        assertEq(bonds.reach(trap, 0, 1 | (10 << 7)), 3);
        assertTrue(bonds.isReached(trap, 3));
    }

    function test_needsAnOlderCommitmentOfOnesOwn() public {
        uint256 id = _post(1, LaunchBond.Kind.FeeNeverRises, 0);
        vm.expectRevert(LaunchBond.NotCommitted.selector);
        _refute(id, 0, DUST_BUY, TRAP_SELL);
        vm.prank(REFUTER);
        bonds.commit(keccak256(abi.encode(REFUTER, id, uint8(0), DUST_BUY, TRAP_SELL, bytes32("salt"))));
        vm.expectRevert(LaunchBond.NotCommitted.selector); // same block
        _refute(id, 0, DUST_BUY, TRAP_SELL);
        vm.roll(block.number + 1);
        vm.expectRevert(LaunchBond.NotCommitted.selector); // someone copying it
        bonds.refute(id, 0, DUST_BUY, TRAP_SELL, "salt");
        _refute(id, 0, DUST_BUY, TRAP_SELL);
    }

    function test_windowAndRelease() public {
        vm.expectRevert(bytes("window"));
        new LaunchBond(factory, 12 hours);
        uint256 id = _post(1, LaunchBond.Kind.FeeNeverRises, 0);
        vm.expectRevert(LaunchBond.WindowOpen.selector);
        bonds.release(id);
        _commit(id, 0, DUST_BUY, TRAP_SELL);
        vm.warp(block.timestamp + 1 days);
        vm.expectRevert(LaunchBond.Closed.selector);
        _refute(id, 0, DUST_BUY, TRAP_SELL);
        uint256 had = LAUNCHER.balance;
        bonds.release(id);
        assertEq(LAUNCHER.balance - had, BOND);
        vm.expectRevert(LaunchBond.Closed.selector);
        bonds.release(id);
    }

    function test_onlyTheLauncherBondsAndErc20Works() public {
        vm.expectRevert(LaunchBond.NotLauncher.selector);
        bonds.post{value: BOND}(0, LaunchBond.Kind.AlwaysSell, 0, address(0), BOND);
        vm.prank(LAUNCHER);
        vm.expectRevert(LaunchBond.BadBond.selector);
        bonds.post{value: 1}(0, LaunchBond.Kind.AlwaysSell, 0, address(0), BOND);
        // not on the factory's list: could be written to never pay a refuter
        LaunchToken own = new LaunchToken("o", "o", 100, LAUNCHER);
        vm.startPrank(LAUNCHER);
        own.approve(address(bonds), 100);
        vm.expectRevert(LaunchBond.BadBond.selector);
        bonds.post(1, LaunchBond.Kind.FeeNeverRises, 0, address(own), 100);
        vm.stopPrank();
        deployCodeTo("LaunchToken.sol:LaunchToken", abi.encode("$", "$", 100, LAUNCHER), LOW);
        LaunchToken money = LaunchToken(LOW);
        vm.startPrank(LAUNCHER);
        money.approve(address(bonds), 100);
        uint256 id = bonds.post(1, LaunchBond.Kind.FeeNeverRises, 0, address(money), 100);
        vm.stopPrank();
        _commit(id, 0, DUST_BUY, TRAP_SELL);
        _refute(id, 0, DUST_BUY, TRAP_SELL);
        assertEq(money.balanceOf(REFUTER), 50);
        assertEq(money.balanceOf(bonds.BURN()), 50);
        assertEq(bonds.claimsOf(1).length, 1);
    }
}
