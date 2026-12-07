// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {OpeningAuction, IClearingVerifier} from "../src/OpeningAuction.sol";

contract Token {
    mapping(address => uint256) public balanceOf;

    function mint(address to, uint256 v) external {
        balanceOf[to] += v;
    }

    function transfer(address to, uint256 v) external returns (bool) {
        balanceOf[msg.sender] -= v;
        balanceOf[to] += v;
        return true;
    }

    function transferFrom(address from, address to, uint256 v) external returns (bool) {
        balanceOf[from] -= v;
        balanceOf[to] += v;
        return true;
    }
}

// Needs `npm run build && npm run fixtures` in zk/ (real proofs, generated verifier).
contract OpeningAuctionTest is Test {
    uint256 constant LOT = 1e18;
    uint256 constant TICK = 1e12;
    uint256 constant FORFEIT_BPS = 1000;
    address constant SELLER = address(0x5e11);

    struct Proof {
        uint256[2] a;
        uint256[2][2] b;
        uint256[2] c;
        uint256 result;
    }

    string json;
    Token token;
    OpeningAuction auction;
    uint256[] price;
    uint256[] qty;
    uint256[] salt;
    uint256[] bidder;
    uint256[] deposit;
    uint256[] commitment;

    function setUp() public {
        json = vm.readFile("test/generated/auction.json");
        price = vm.parseJsonUintArray(json, ".price");
        qty = vm.parseJsonUintArray(json, ".qty");
        salt = vm.parseJsonUintArray(json, ".salt");
        bidder = vm.parseJsonUintArray(json, ".bidder");
        deposit = vm.parseJsonUintArray(json, ".deposit");
        commitment = vm.parseJsonUintArray(json, ".commitment");
        token = new Token();
        auction = new OpeningAuction(_config(address(0)));
        token.mint(address(auction), _config(address(0)).supplyLots * LOT);
    }

    function _config(address currency) internal returns (OpeningAuction.Config memory) {
        return OpeningAuction.Config({
            token: address(token),
            currency: currency,
            seller: SELLER,
            verifier: IClearingVerifier(deployCode("ClearingVerifier.sol:ClearingVerifier")),
            proverKey: bytes32(uint256(1)),
            lot: LOT,
            tick: TICK,
            supplyLots: vm.parseJsonUint(json, ".supply"),
            reservePrice: vm.parseJsonUint(json, ".reserve"),
            minDepositTicks: 100,
            forfeitBps: FORFEIT_BPS,
            commitEnd: block.timestamp + 100,
            proveEnd: block.timestamp + 200,
            revealEnd: block.timestamp + 300,
            voidAt: block.timestamp + 400
        });
    }

    function _commitAll() internal {
        for (uint256 i = 0; i < 16; i++) {
            address who = address(uint160(bidder[i]));
            vm.deal(who, deposit[i] * TICK);
            vm.prank(who);
            auction.commit{value: deposit[i] * TICK}(commitment[i], deposit[i] * TICK);
        }
    }

    function _proof(string memory key) internal view returns (Proof memory p) {
        uint256[] memory a = vm.parseJsonUintArray(json, string.concat(key, ".a"));
        uint256[] memory b0 = vm.parseJsonUintArray(json, string.concat(key, ".b[0]"));
        uint256[] memory b1 = vm.parseJsonUintArray(json, string.concat(key, ".b[1]"));
        uint256[] memory c = vm.parseJsonUintArray(json, string.concat(key, ".c"));
        p = Proof([a[0], a[1]], [[b0[0], b0[1]], [b1[0], b1[1]]], [c[0], c[1]], vm.parseJsonUint(json, string.concat(key, ".result")));
    }

    function _settle(Proof memory p) internal {
        auction.settle(p.a, p.b, p.c, p.result);
    }

    function _withdraw() internal {
        vm.prank(SELLER);
        auction.withdraw();
    }

    // claims every bid and the seller's share; every wei and token must be accounted for
    function _claimAll() internal returns (uint256 paid) {
        _withdraw();
        uint256 supply = vm.parseJsonUint(json, ".supply") * LOT;
        uint256 tokens = token.balanceOf(SELLER);
        for (uint256 i = 0; i < auction.bidCount(); i++) {
            auction.claim(i);
            address who = address(uint160(bidder[i]));
            tokens += token.balanceOf(who);
            paid += deposit[i] * TICK - who.balance;
        }
        assertEq(tokens, supply, "tokens");
        assertEq(address(auction).balance, 0, "dust left");
        assertEq(SELLER.balance, paid, "seller got what bidders paid");
    }

    function test_sealedSettleAndClaims() public {
        _commitAll();
        skip(100);
        Proof memory p = _proof(".sealedProof");
        uint256 g = gasleft();
        _settle(p);
        emit log_named_uint("settle gas", g - gasleft());
        // 2000 x 104 (bid 14), 800 x 91, 700 x 92, ... in price order until 550 lots are gone
        uint256 clearing = auction.clearingPrice();
        assertEq(clearing, 500);
        assertEq(auction.allocation(0), 0, "underfunded bid");
        assertEq(auction.allocation(14), qty[14]);
        assertLt(auction.allocation(5), qty[5], "last tied bid is partly filled");
        _claimAll();
        assertEq(token.balanceOf(address(uint160(bidder[1]))), qty[1] * LOT);
        assertEq(address(uint160(bidder[1])).balance, (deposit[1] - qty[1] * clearing) * TICK);
        vm.expectRevert(OpeningAuction.Done.selector);
        auction.claim(1);
        vm.prank(SELLER);
        vm.expectRevert(OpeningAuction.Done.selector);
        auction.withdraw();
        vm.expectRevert(OpeningAuction.NotSeller.selector);
        auction.withdraw();
        vm.expectRevert(OpeningAuction.Done.selector);
        _settle(p);
    }

    function test_changedResultOrProofRejected() public {
        _commitAll();
        skip(100);
        Proof memory p = _proof(".sealedProof");
        uint256 result = p.result;
        for (uint256 bit = 0; bit < 140; bit += 13) {
            p.result = result ^ (1 << bit);
            vm.expectRevert(OpeningAuction.BadProof.selector);
            _settle(p);
        }
        // the fallback proof does not fit the sealed statement
        Proof memory other = _proof(".openProof");
        vm.expectRevert(OpeningAuction.BadProof.selector);
        _settle(other);
    }

    function test_fallbackRevealSettleForfeit() public {
        _commitAll();
        skip(200);
        Proof memory sealedProof = _proof(".sealedProof");
        vm.expectRevert(OpeningAuction.WrongPhase.selector);
        _settle(sealedProof);
        vm.expectRevert(OpeningAuction.BadOpening.selector);
        auction.reveal(0, price[0] + 1, qty[0], salt[0]);
        for (uint256 i = 0; i < 16; i++) {
            if (i != 1 && i != 14) auction.reveal(i, price[i], qty[i], salt[i]);
        }
        skip(100);
        vm.expectRevert(OpeningAuction.WrongPhase.selector);
        auction.reveal(1, price[1], qty[1], salt[1]);
        // leaving out the unrevealed bids is mandatory: the proof over all bids no longer fits
        vm.expectRevert(OpeningAuction.BadProof.selector);
        _settle(sealedProof);
        vm.prank(address(0xa11ce));
        _settle(_proof(".openProof"));
        assertEq(auction.allocation(1), 0);
        assertEq(auction.allocation(14), 0);
        auction.claim(1);
        assertEq(address(uint160(bidder[1])).balance, deposit[1] * TICK * (10_000 - FORFEIT_BPS) / 10_000);
        _withdraw();
        for (uint256 i = 0; i < 16; i++) {
            if (i != 1) auction.claim(i);
        }
        assertEq(address(auction).balance, 0);
    }

    function test_voidRefundsRevealedBidsInFull() public {
        _commitAll();
        vm.expectRevert(OpeningAuction.WrongPhase.selector);
        auction.claim(0);
        skip(200);
        for (uint256 i = 0; i < 16; i++) {
            auction.reveal(i, price[i], qty[i], salt[i]);
        }
        skip(200);
        Proof memory p = _proof(".openProof");
        vm.expectRevert(OpeningAuction.WrongPhase.selector);
        _settle(p);
        assertEq(_claimAll(), 0);
    }

    function test_commitRules() public {
        vm.deal(address(this), 1e30);
        vm.expectRevert(OpeningAuction.BadDeposit.selector);
        auction.commit{value: 99 * TICK}(1, 99 * TICK);
        vm.expectRevert(OpeningAuction.BadDeposit.selector);
        auction.commit{value: 100 * TICK + 1}(1, 100 * TICK + 1);
        vm.expectRevert(OpeningAuction.BadDeposit.selector);
        auction.commit{value: (1 << 20) * TICK}(1, (1 << 20) * TICK);
        vm.expectRevert(OpeningAuction.BadDeposit.selector);
        auction.commit{value: 100 * TICK}(1, 101 * TICK);
        vm.expectRevert(OpeningAuction.BadCommitment.selector);
        auction.commit{value: 100 * TICK}(0, 100 * TICK);
        for (uint256 i = 0; i < 16; i++) {
            auction.commit{value: 100 * TICK}(i + 1, 100 * TICK);
        }
        vm.expectRevert(OpeningAuction.Full.selector);
        auction.commit{value: 100 * TICK}(99, 100 * TICK);
        skip(100);
        vm.expectRevert(OpeningAuction.WrongPhase.selector);
        auction.commit{value: 100 * TICK}(99, 100 * TICK);
        OpeningAuction unfunded = new OpeningAuction(_config(address(0)));
        vm.expectRevert(OpeningAuction.NotFunded.selector);
        unfunded.commit{value: 100 * TICK}(1, 100 * TICK);
    }

    // known limit: one actor fills every slot and never reveals. It costs forfeitBps of the deposits
    // whether somebody settles the empty auction or the auction is voided.
    function test_slotSpamCost() public {
        address spammer = address(0xbad);
        uint256 minimum = 100 * TICK;
        vm.deal(spammer, 16 * minimum);
        vm.startPrank(spammer);
        for (uint256 i = 0; i < 16; i++) {
            auction.commit{value: minimum}(i + 1, minimum);
        }
        vm.stopPrank();
        vm.deal(address(this), minimum);
        vm.expectRevert(OpeningAuction.Full.selector);
        auction.commit{value: minimum}(99, minimum);

        skip(300);
        uint256 beforeSettle = vm.snapshotState();
        _settle(_proof(".emptyProof"));
        _assertSpamCost(spammer, minimum);

        vm.revertToState(beforeSettle);
        skip(100);
        _assertSpamCost(spammer, minimum);
    }

    function _assertSpamCost(address spammer, uint256 minimum) internal {
        for (uint256 i = 0; i < 16; i++) {
            auction.claim(i);
        }
        _withdraw();
        uint256 cost = 16 * minimum * FORFEIT_BPS / 10_000;
        assertEq(spammer.balance, 16 * minimum - cost);
        assertEq(SELLER.balance, cost);
        assertEq(address(auction).balance, 0);
    }

    function test_erc20Currency() public {
        Token usd = new Token();
        auction = new OpeningAuction(_config(address(usd)));
        token.mint(address(auction), vm.parseJsonUint(json, ".supply") * LOT);
        for (uint256 i = 0; i < 16; i++) {
            address who = address(uint160(bidder[i]));
            usd.mint(who, deposit[i] * TICK);
            vm.prank(who);
            auction.commit(commitment[i], deposit[i] * TICK);
        }
        skip(100);
        _settle(_proof(".sealedProof"));
        _withdraw();
        for (uint256 i = 0; i < 16; i++) {
            auction.claim(i);
        }
        assertEq(usd.balanceOf(address(auction)), 0);
        assertGt(usd.balanceOf(SELLER), 0);
    }
}
