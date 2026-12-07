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

    function transferFrom(address from, address to, uint256 v) external virtual returns (bool) {
        balanceOf[from] -= v;
        balanceOf[to] += v;
        return true;
    }
}

// takes one tick out of every transferFrom
contract FeeToken is Token {
    function transferFrom(address from, address to, uint256 v) external override returns (bool) {
        balanceOf[from] -= v;
        balanceOf[to] += v - 1e12;
        return true;
    }
}

// cannot be paid by a push
contract Refuser {
    bool open;

    receive() external payable {
        require(open);
    }

    function collect(OpeningAuction auction) external {
        open = true;
        auction.claimRefund();
    }
}

// Needs `npm run build && npm run fixtures` in zk/ (real proofs, generated verifier).
contract OpeningAuctionTest is Test {
    uint256 constant LOT = 1e18;
    uint256 constant TICK = 1e12;
    uint256 constant FORFEIT_BPS = 1000;
    address constant SELLER = address(0x5e11);
    // seconds after creation
    uint256 constant COMMIT_END = 100;
    uint256 constant PROVE_END = COMMIT_END + 10 minutes;
    uint256 constant REVEAL_END = PROVE_END + 1 days;
    uint256 constant VOID_AT = REVEAL_END + 1 days;

    struct Proof {
        uint256[2] a;
        uint256[2][2] b;
        uint256[2] c;
        uint256 result;
    }

    string json;
    uint256 start;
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
        start = block.timestamp;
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
            commitEnd: block.timestamp + COMMIT_END,
            proveEnd: block.timestamp + PROVE_END,
            revealEnd: block.timestamp + REVEAL_END,
            voidAt: block.timestamp + VOID_AT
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

    function _at(uint256 secondsAfterCreation) internal {
        vm.warp(start + secondsAfterCreation);
    }

    // bids 0 (underfunded) and 13 (below the reserve) are invalid
    function _forfeitOf(uint256 i) internal view returns (uint256) {
        return deposit[i] * TICK * FORFEIT_BPS / 10_000;
    }

    function _revealValid(bool skipTwo) internal {
        for (uint256 i = 0; i < 16; i++) {
            if (i != 0 && i != 13 && !(skipTwo && (i == 1 || i == 14))) auction.reveal(i, price[i], qty[i], salt[i]);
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
        _at(COMMIT_END);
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
        assertEq(address(uint160(bidder[0])).balance, deposit[0] * TICK - _forfeitOf(0), "underfunded bid forfeits");
        assertEq(address(uint160(bidder[13])).balance, deposit[13] * TICK - _forfeitOf(13), "below reserve forfeits");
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
        _at(COMMIT_END);
        Proof memory p = _proof(".sealedProof");
        uint256 result = p.result;
        for (uint256 bit = 0; bit < 156; bit += 13) {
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
        _at(PROVE_END);
        Proof memory sealedProof = _proof(".sealedProof");
        vm.expectRevert(OpeningAuction.WrongPhase.selector);
        _settle(sealedProof);
        vm.expectRevert(OpeningAuction.BadOpening.selector);
        auction.reveal(0, price[0] + 1, qty[0], salt[0]);
        vm.expectRevert(OpeningAuction.BadOpening.selector);
        auction.reveal(0, price[0], qty[0], salt[0]);
        vm.expectRevert(OpeningAuction.BadOpening.selector);
        auction.reveal(13, price[13], qty[13], salt[13]);
        _revealValid(true);
        _at(REVEAL_END);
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
        _at(PROVE_END);
        _revealValid(false);
        _at(VOID_AT);
        Proof memory p = _proof(".openProof");
        vm.expectRevert(OpeningAuction.WrongPhase.selector);
        _settle(p);
        assertEq(_claimAll(), _forfeitOf(0) + _forfeitOf(13), "only the invalid bids pay");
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
        _at(COMMIT_END);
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

        _at(REVEAL_END);
        uint256 beforeSettle = vm.snapshotState();
        _settle(_proof(".emptyProof"));
        _assertSpamCost(spammer, minimum);

        vm.revertToState(beforeSettle);
        _at(VOID_AT);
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

    // H1: a launcher cannot leave bidders a one second reveal window or take their whole deposit
    function test_windowsAndForfeitAreBounded() public {
        OpeningAuction.Config memory c = _config(address(0));
        c.revealEnd = c.proveEnd + 1;
        _rejects(c);
        c = _config(address(0));
        c.forfeitBps = 10_000;
        _rejects(c);
        c = _config(address(0));
        c.forfeitBps = 499;
        _rejects(c);
        c = _config(address(0));
        c.proveEnd = c.commitEnd + 10 minutes - 1;
        _rejects(c);
        c = _config(address(0));
        c.proveEnd = c.commitEnd + 1 days + 1;
        _rejects(c);
        c = _config(address(0));
        c.voidAt = c.revealEnd + 1 days - 1;
        _rejects(c);
    }

    function _rejects(OpeningAuction.Config memory c) internal {
        vm.expectRevert(OpeningAuction.BadConfig.selector);
        new OpeningAuction(c);
    }

    // H2: bids priced under the reserve settle, sell nothing and each lose forfeitBps
    function test_squattingBelowReserveCostsForfeit() public {
        uint256[] memory commitments = vm.parseJsonUintArray(json, ".squatCommitment");
        uint256 amount = 100 * TICK;
        for (uint256 i = 0; i < 16; i++) {
            address who = address(uint160(0x2000 + i));
            vm.deal(who, amount);
            vm.prank(who);
            auction.commit{value: amount}(commitments[i], amount);
        }
        _at(COMMIT_END);
        _settle(_proof(".squatProof"));
        assertEq(auction.clearingPrice(), 0);
        _withdraw();
        for (uint256 i = 0; i < 16; i++) {
            auction.claim(i);
            assertEq(address(uint160(0x2000 + i)).balance, amount * (10_000 - FORFEIT_BPS) / 10_000);
        }
        assertEq(SELLER.balance, 16 * amount * FORFEIT_BPS / 10_000);
        assertEq(address(auction).balance, 0);
    }

    function _commitAs(address who, uint256 commitment_, uint256 ticks) internal {
        vm.deal(who, ticks * TICK);
        vm.prank(who);
        auction.commit{value: ticks * TICK}(commitment_, ticks * TICK);
    }

    // H2: when full, a strictly larger deposit takes the slot of the smallest (the latest of equals)
    function test_largerDepositEvictsTheSmallest() public {
        Refuser refuser = new Refuser();
        for (uint256 i = 0; i < 14; i++) {
            _commitAs(address(uint160(0x3000 + i)), i + 1, 500);
        }
        _commitAs(address(0xAAA), 100, 200);
        _commitAs(address(refuser), 101, 200);
        vm.deal(address(0xBBB), 200 * TICK);
        vm.prank(address(0xBBB));
        vm.expectRevert(OpeningAuction.Full.selector);
        auction.commit{value: 200 * TICK}(102, 200 * TICK);

        // the latest of the two smallest goes first; it refuses the push, so it is owed instead
        vm.expectEmit(true, true, false, true);
        emit OpeningAuction.Evicted(15, address(refuser), 200 * TICK);
        _commitAs(address(0xBBB), 102, 201);
        assertEq(auction.refunds(address(refuser)), 200 * TICK);
        // then the other one, which is paid at once
        _commitAs(address(0xCCC), 103, 300);
        assertEq(address(0xAAA).balance, 200 * TICK);
        (address holder, uint32 ticks,,, uint256 c) = auction.bids(14);
        assertEq(holder, address(0xCCC));
        assertEq(ticks, 300);
        assertEq(c, 103);
        assertEq(auction.bidCount(), 16);

        refuser.collect(auction);
        assertEq(address(refuser).balance, 200 * TICK);
        _at(VOID_AT);
        for (uint256 i = 0; i < 16; i++) {
            auction.claim(i);
        }
        _withdraw();
        assertEq(address(auction).balance, 0, "every wei accounted for");
    }

    // L1: a currency that keeps a fee credits only what arrived
    function test_depositIsWhatArrives() public {
        FeeToken usd = new FeeToken();
        auction = new OpeningAuction(_config(address(usd)));
        token.mint(address(auction), vm.parseJsonUint(json, ".supply") * LOT);
        usd.mint(address(this), 301 * TICK);
        auction.commit(1, 301 * TICK);
        (, uint32 ticks,,,) = auction.bids(0);
        assertEq(ticks, 300);
        assertEq(usd.balanceOf(address(auction)), 300 * TICK);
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
        _at(COMMIT_END);
        _settle(_proof(".sealedProof"));
        _withdraw();
        for (uint256 i = 0; i < 16; i++) {
            auction.claim(i);
        }
        assertEq(usd.balanceOf(address(auction)), 0);
        assertGt(usd.balanceOf(SELLER), 0);
    }
}
