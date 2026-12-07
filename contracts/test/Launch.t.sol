// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {PoolManager} from "@uniswap/v4-core/src/PoolManager.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {SwapParams, ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolModifyLiquidityTest} from "@uniswap/v4-core/src/test/PoolModifyLiquidityTest.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {CustomRevert} from "@uniswap/v4-core/src/libraries/CustomRevert.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {LaunchFactory} from "../src/LaunchFactory.sol";
import {LaunchToken} from "../src/LaunchToken.sol";
import {RuleHook} from "../src/RuleHook.sol";
import {RuleSchema} from "../src/RuleSchema.sol";
import {AuctionDeployer} from "../src/AuctionDeployer.sol";
import {OpeningAuction, IClearingVerifier} from "../src/OpeningAuction.sol";
import {ILaunchFactory} from "../src/interfaces/ILaunchFactory.sol";
import {ICircuits} from "../src/interfaces/ICircuits.sol";
import {Processor} from "../infra/Processor.sol";

contract YesVerifier {
    function verifyProof(uint256[2] calldata, uint256[2][2] calldata, uint256[2] calldata, uint256[36] calldata)
        external
        pure
        returns (bool)
    {
        return true;
    }
}

/// deployment and swap helpers, without tests
contract LaunchSetup is Test {
    using StateLibrary for IPoolManager;

    uint256 constant SUPPLY = 1e27;
    int24 constant START = 138_180; // about a million tokens per coin
    address constant LAUNCHER = address(0x1a);
    address constant PROTOCOL = address(0x9e);
    uint256 constant VALID0 = 1 << 140;
    address constant LOW = address(0x1001);
    address constant HIGH = address(0xFFfFfFffFFfffFFfFFfFFFFFffFFFffffFfFFFfF);
    bytes32 constant PROVER_KEY = bytes32(uint256(0x9707e5));
    uint256 constant VOID_AFTER = 100 + 10 minutes + 2 days;

    IPoolManager manager;
    PoolSwapTest router;
    Processor processor;
    LaunchFactory factory;
    RuleHook hook;
    uint256 honest;
    uint256 trap;
    string json;

    receive() external payable {}

    function setUp() public virtual {
        manager = _manager();
        router = new PoolSwapTest(manager);
        json = vm.readFile("test/fixtures/rules.json");
        _rules();
        AuctionDeployer deployer = new AuctionDeployer();
        IClearingVerifier verifier = IClearingVerifier(address(new YesVerifier()));
        bytes32 salt = _mine();
        factory = new LaunchFactory(manager, ICircuits(address(processor)), verifier, deployer, PROVER_KEY, _quotes(), PROTOCOL, 2000, salt);
        hook = factory.hook();
        vm.deal(address(this), 1000 ether);
    }

    function _quotes() internal pure returns (address[] memory q) {
        q = new address[](2);
        (q[0], q[1]) = (LOW, HIGH);
    }

    function _manager() internal virtual returns (IPoolManager) {
        return new PoolManager(address(this));
    }

    function _rules() internal virtual {
        processor = new Processor();
        honest = processor.tapeout(vm.parseJsonBytes(json, ".honest"), 18, 4);
        trap = processor.tapeout(vm.parseJsonBytes(json, ".trap"), 18, 4);
    }

    /// finds the hook salt for the factory this test deploys next
    function _mine() internal view returns (bytes32) {
        address at = vm.computeCreateAddress(address(this), vm.getNonce(address(this)));
        bytes32 codeHash = keccak256(
            abi.encodePacked(type(RuleHook).creationCode, abi.encode(manager, processor, PROTOCOL, uint256(2000)))
        );
        for (uint256 salt = 0;; salt++) {
            address a = vm.computeCreate2Address(bytes32(salt), codeHash, at);
            if (uint160(a) & 0x3fff == (1 << 13 | 1 << 11 | 1 << 6 | 1 << 2)) return bytes32(salt);
        }
        revert();
    }

    function _launch(uint256 circuit) internal returns (LaunchToken token, PoolKey memory key) {
        vm.prank(LAUNCHER);
        (, address t) = factory.launch("Demo", "DEMO", SUPPLY, circuit, address(0), START);
        token = LaunchToken(t);
        key = _key(t);
        token.approve(address(router), type(uint256).max);
    }

    function _key(address t) internal view returns (PoolKey memory) {
        return PoolKey(Currency.wrap(address(0)), Currency.wrap(t), 0, 60, IHooks(address(hook)));
    }

    /// negative = exact input
    function _swap(PoolKey memory key, bool isBuy, int256 specified) internal {
        router.swap{value: isBuy ? 100 ether : 0}(
            key,
            SwapParams(isBuy, specified, isBuy ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1),
            PoolSwapTest.TestSettings(false, false),
            ""
        );
    }

}

contract LaunchTest is LaunchSetup {
    using StateLibrary for IPoolManager;

    function test_encoderMatchesSharedVectors() public view {
        string memory v = vm.readFile("../circuits/rules/vectors.json");
        bool[] memory isSell = vm.parseJsonBoolArray(v, ".isSell");
        uint256[] memory amount = vm.parseJsonUintArray(v, ".amount");
        uint256[] memory age = vm.parseJsonUintArray(v, ".age");
        uint256[] memory volume = vm.parseJsonUintArray(v, ".volume");
        uint256[] memory supply = vm.parseJsonUintArray(v, ".supply");
        uint256[] memory features = vm.parseJsonUintArray(v, ".features");
        assertEq(features.length, 44);
        for (uint256 i = 0; i < features.length; i++) {
            assertEq(RuleSchema.encode(isSell[i], amount[i], age[i], volume[i], supply[i]), features[i]);
        }
    }

    function test_processorStepMatchesReference() public view {
        uint256[] memory state = vm.parseJsonUintArray(json, ".state");
        uint256[] memory x = vm.parseJsonUintArray(json, ".x");
        for (uint256 i = 0; i < x.length; i++) {
            (bytes memory next, bytes memory out) = processor.step(
                honest, abi.encodePacked(uint8(state[i])), abi.encodePacked(uint8(x[i]), uint8(x[i] >> 8), uint8(x[i] >> 16))
            );
            assertEq(uint8(next[0]), vm.parseJsonUintArray(json, ".next")[i]);
            assertEq(uint8(out[0]), vm.parseJsonUintArray(json, ".out")[i]);
        }
    }

    function test_launchLocksSupplyAndRecords() public {
        (LaunchToken token,) = _launch(honest);
        assertEq(token.totalSupply(), SUPPLY);
        assertApproxEqAbs(token.balanceOf(address(manager)), SUPPLY, 1e12); // no function removes it
        ILaunchFactory.Launch memory l = factory.getLaunch(0);
        assertEq(l.netlistHash, sha256(processor.netlist(honest)));
        assertEq(l.launcher, LAUNCHER);
        assertTrue(l.poolId != 0);
    }

    function test_buySellFeeStateAndClaim() public {
        (LaunchToken token, PoolKey memory key) = _launch(honest);
        // exact output buy of 0.5% of supply: the fee is paid on top, in the coin
        uint256 coinBefore = address(this).balance;
        _swap(key, true, int256(SUPPLY / 200));
        assertEq(token.balanceOf(address(this)), SUPPLY / 200);
        uint256 paid = coinBefore - address(this).balance;
        uint256 owedCoin = hook.owed(LAUNCHER, key.currency0) + hook.owed(PROTOCOL, key.currency0);
        assertApproxEqAbs(owedCoin, paid * 300 / 10_000, 2); // 3% of everything paid
        assertEq(hook.owed(PROTOCOL, key.currency0), owedCoin * 2000 / 10_000);

        // exact input sell: 3% of the coin out
        coinBefore = address(this).balance;
        _swap(key, false, -int256(SUPPLY / 400));
        uint256 got = address(this).balance - coinBefore;
        uint256 owedNow = hook.owed(LAUNCHER, key.currency0) + hook.owed(PROTOCOL, key.currency0);
        assertApproxEqAbs((owedNow - owedCoin) * 9700, got * 300, 20_000);

        uint256 share = hook.owed(LAUNCHER, key.currency0);
        uint256 had = LAUNCHER.balance;
        vm.prank(LAUNCHER);
        hook.claim(key.currency0);
        assertEq(LAUNCHER.balance - had, share);
    }

    function test_deniedSwapRevertsEverything() public {
        (LaunchToken token, PoolKey memory key) = _launch(honest);
        uint256 coin = address(this).balance;
        (uint160 price,,,) = manager.getSlot0(key.toId());
        uint24 features = RuleSchema.encode(false, SUPPLY / 100, 0, 0, SUPPLY); // 1% is above the launch cap
        vm.expectRevert(
            abi.encodeWithSelector(
                CustomRevert.WrappedError.selector,
                address(hook),
                IHooks.afterSwap.selector,
                abi.encodeWithSelector(RuleHook.RuleDenied.selector, uint8(1), features, uint8(0)),
                abi.encodeWithSelector(Hooks.HookCallFailed.selector)
            )
        );
        this.buy(key, int256(SUPPLY / 100));
        (uint160 after_,,,) = manager.getSlot0(key.toId());
        (,, uint256 volume,,, uint8 state,) = hook.pools(key.toId());
        assertEq(after_, price);
        assertEq(address(this).balance, coin);
        assertEq(token.balanceOf(address(this)), 0);
        assertEq(volume + state, 0);
    }

    /// the fee is always on the side the swap computed, as a return delta
    function test_feeIsTakenFromTheUnspecifiedCurrency() public {
        (LaunchToken token, PoolKey memory key) = _launch(honest);
        // exact input buy: unspecified = token out
        _swap(key, true, -0.001 ether);
        uint256 got = token.balanceOf(address(this));
        assertApproxEqAbs(_owed(key.currency1), (got + _owed(key.currency1)) * 300 / 10_000, 2);
        assertEq(_owed(key.currency0), 0);
        // exact input sell: unspecified = coin out
        uint256 coin = address(this).balance;
        _swap(key, false, -int256(got / 2));
        got = address(this).balance - coin;
        uint256 coinFee = _owed(key.currency0);
        assertApproxEqAbs(coinFee, (got + coinFee) * 300 / 10_000, 2);
        // exact output sell: unspecified = token in, charged on top
        uint256 tokens = token.balanceOf(address(this));
        uint256 tokenFee = _owed(key.currency1);
        _swap(key, false, 0.0001 ether);
        uint256 spent = tokens - token.balanceOf(address(this));
        tokenFee = _owed(key.currency1) - tokenFee;
        assertApproxEqAbs(tokenFee, spent * 300 / 10_000, 2);
        // the hook holds claims for exactly what it owes
        assertEq(manager.balanceOf(address(hook), key.currency0.toId()), _owed(key.currency0));
        assertEq(manager.balanceOf(address(hook), key.currency1.toId()), _owed(key.currency1));
    }

    function _owed(Currency c) internal view returns (uint256) {
        return hook.owed(LAUNCHER, c) + hook.owed(PROTOCOL, c);
    }

    function test_phasesOpenWithAgeAndStick() public {
        (, PoolKey memory key) = _launch(honest);
        vm.warp(block.timestamp + 4096);
        _swap(key, true, int256(SUPPLY / 200)); // old enough, but nothing has traded yet
        (,,,,, uint8 state,) = hook.pools(key.toId());
        assertEq(state, 0);
        // round trips reach volume, and with age already there every phase opens
        for (uint256 i = 0; i < 40; i++) {
            _swap(key, true, int256(SUPPLY / 200));
            _swap(key, false, -int256(SUPPLY / 200));
        }
        _swap(key, true, int256(SUPPLY / 25)); // 4%: above every cap, allowed in the last phase
        (,,,,, state,) = hook.pools(key.toId());
        assertEq(state, 7);
    }

    function buy(PoolKey memory key, int256 amount) external {
        _swap(key, true, amount);
    }

    function test_trapTakesNinetyPercentOfALargeSell() public {
        (, PoolKey memory key) = _launch(trap);
        _swap(key, true, int256(SUPPLY / 200));
        vm.warp(block.timestamp + 512);
        uint256 before = address(this).balance;
        uint256 owedBefore = hook.owed(LAUNCHER, key.currency0);
        _swap(key, false, -int256(SUPPLY / 200));
        uint256 got = address(this).balance - before;
        uint256 fee = (hook.owed(LAUNCHER, key.currency0) - owedBefore) * 10_000 / 8000;
        assertApproxEqAbs(fee, got * 9, 100);
    }

    /// asking for an exact amount out must not get a cheaper rate: the trap tier takes 90% either way
    function test_exactOutputSellPaysTheSameRate() public {
        (LaunchToken token, PoolKey memory key) = _launch(trap);
        vm.warp(block.timestamp + 512);
        _swap(key, true, int256(SUPPLY * 3 / 100));
        uint256 had = token.balanceOf(address(this));
        uint256 owedBefore = hook.owed(LAUNCHER, key.currency1);
        _swap(key, false, 1.5 ether);
        uint256 spent = had - token.balanceOf(address(this));
        uint256 fee = (hook.owed(LAUNCHER, key.currency1) - owedBefore) * 10_000 / 8000;
        assertApproxEqRel(fee, spent * 9 / 10, 1e12);
    }

    function test_nobodyElseAddsLiquidity() public {
        (LaunchToken token, PoolKey memory key) = _launch(honest);
        _swap(key, true, int256(SUPPLY / 200));
        PoolModifyLiquidityTest lp = new PoolModifyLiquidityTest(manager);
        token.approve(address(lp), type(uint256).max);
        vm.expectRevert(
            abi.encodeWithSelector(
                CustomRevert.WrappedError.selector,
                address(hook),
                IHooks.beforeAddLiquidity.selector,
                abi.encodeWithSelector(RuleHook.NotFactory.selector),
                abi.encodeWithSelector(Hooks.HookCallFailed.selector)
            )
        );
        lp.modifyLiquidity{value: 1 ether}(key, ModifyLiquidityParams(-600, 600, 1e18, 0), "");
    }

    /// the presets without latches: the processor returns no state, and the hook has to cope
    function test_flatPresetsLaunchAndTrade() public {
        string[2] memory keys = [".flat1", ".free"];
        uint256[2] memory bps = [uint256(100), 0];
        for (uint256 i = 0; i < 2; i++) {
            (LaunchToken token, PoolKey memory key) = _launch(processor.tapeout(vm.parseJsonBytes(json, keys[i]), 18, 4));
            uint256 owedBefore = hook.owed(LAUNCHER, key.currency0);
            uint256 coin = address(this).balance;
            _swap(key, true, int256(SUPPLY / 25)); // far above the standard rule's launch cap
            uint256 paid = coin - address(this).balance;
            uint256 fee = (hook.owed(LAUNCHER, key.currency0) - owedBefore) * 10_000 / 8000;
            assertApproxEqAbs(fee, paid * bps[i] / 10_000, 4);
            _swap(key, false, -int256(token.balanceOf(address(this))));
            assertEq(token.balanceOf(address(this)), 0);
            (,,,,, uint8 state,) = hook.pools(key.toId());
            assertEq(state, 0);
        }
    }

    function test_onlyFactoryOpensPoolsAndOnlyManagerCallsHook() public {
        LaunchToken other = new LaunchToken("x", "x", 1, address(this));
        vm.expectRevert();
        manager.initialize(_key(address(other)), TickMath.getSqrtPriceAtTick(0));
        vm.expectRevert(RuleHook.NotFactory.selector);
        hook.register(PoolId.wrap(0), 1, 1, address(this), false);
        vm.expectRevert(RuleHook.NotPoolManager.selector);
        hook.beforeInitialize(address(factory), _key(address(other)), 0);
    }

    function test_unknownCircuitIsRefused() public {
        vm.expectRevert();
        factory.launch("x", "x", SUPPLY, 99, address(0), START);
    }

    // ---- ERC-20 quote, on both sides of the token's address ----

    function _quote(address at) internal returns (LaunchToken) {
        return _quote(at, 1e30);
    }

    function _quote(address at, uint256 supply) internal returns (LaunchToken q) {
        deployCodeTo("LaunchToken.sol:LaunchToken", abi.encode("Q", "Q", supply, address(this)), at);
        q = LaunchToken(at);
        q.approve(address(router), type(uint256).max);
        q.approve(address(this), type(uint256).max);
    }

    function _roundTrip(LaunchToken q, address token, int256 size) internal {
        bool quoteIs0 = address(q) < token;
        (address a, address b) = quoteIs0 ? (address(q), token) : (token, address(q));
        PoolKey memory key = PoolKey(Currency.wrap(a), Currency.wrap(b), 0, 60, IHooks(address(hook)));
        uint256 had = LaunchToken(token).balanceOf(address(this));
        _swapAny(key, quoteIs0, -size);
        uint256 bought = LaunchToken(token).balanceOf(address(this)) - had;
        assertGt(bought, 0);
        LaunchToken(token).approve(address(router), type(uint256).max);
        uint256 quoteHad = q.balanceOf(address(this));
        _swapAny(key, !quoteIs0, -int256(bought));
        assertGt(q.balanceOf(address(this)), quoteHad);
        assertLt(q.balanceOf(address(this)) - quoteHad, uint256(size)); // fees both ways
    }

    function _swapAny(PoolKey memory key, bool zeroForOne, int256 specified) internal {
        router.swap(
            key,
            SwapParams(zeroForOne, specified, zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1),
            PoolSwapTest.TestSettings(false, false),
            ""
        );
    }

    function test_erc20QuoteLaunchBothOrders() public {
        for (uint256 i = 0; i < 2; i++) {
            LaunchToken q = _quote(i == 0 ? LOW : HIGH);
            (, address token) = factory.launch("D", "D", SUPPLY, honest, address(q), 0);
            _roundTrip(q, token, 1e18);
        }
    }

    function test_erc20QuoteAuctionSeedBothOrders() public {
        for (uint256 i = 0; i < 2; i++) {
            LaunchToken q = _quote(i == 0 ? LOW : HIGH);
            uint256 t = block.timestamp;
            ILaunchFactory.AuctionParams memory a = ILaunchFactory.AuctionParams(
                SUPPLY / 2000, 1e12, 1000, 100, 100, 1000, t + 100, t + 100 + 10 minutes, t + 100 + 10 minutes + 1 days, t + VOID_AFTER
            );
            (uint256 id, address token, address au) = factory.launchWithAuction("A", "A", SUPPLY, honest, address(q), a);
            q.approve(au, type(uint256).max);
            OpeningAuction(payable(au)).commit(1, 200_000 * 1e12);
            vm.warp(t + 100);
            uint256[2] memory z;
            uint256[2][2] memory zz;
            OpeningAuction(payable(au)).settle(z, zz, z, 150 | (uint256(200) << 12) | VALID0);
            factory.seed(id);
            assertLt(q.balanceOf(address(factory)), 1e6);
            assertLt(LaunchToken(token).balanceOf(address(factory)), 1e15);
            _roundTrip(q, token, 1e15);
        }
    }

    // ---- opening auction ----

    function _params(uint256 lot, uint256 tick, uint256 supplyLots, uint256 reserve)
        internal
        view
        returns (ILaunchFactory.AuctionParams memory)
    {
        uint256 t = block.timestamp;
        return ILaunchFactory.AuctionParams(
            lot, tick, supplyLots, reserve, 1, 1000, t + 100, t + 100 + 10 minutes, t + 100 + 10 minutes + 1 days, t + VOID_AFTER
        );
    }

    function test_unfairSchedulesAndForfeitsAreRefused() public {
        for (uint256 i = 0; i < 6; i++) {
            ILaunchFactory.AuctionParams memory a = _params(SUPPLY / 2000, 1e12, 1000, 100);
            if (i == 0) a.proveEnd = a.commitEnd + 10 minutes - 1;
            if (i == 1) a.proveEnd = a.commitEnd + 1 days + 1;
            if (i == 2) a.revealEnd = a.proveEnd + 1 days - 1;
            if (i == 3) a.voidAt = a.revealEnd + 1 days - 1;
            if (i == 4) a.forfeitBps = 499;
            if (i == 5) a.forfeitBps = 1001;
            vm.expectRevert(LaunchFactory.BadSchedule.selector);
            factory.launchWithAuction("A", "A", SUPPLY, honest, address(0), a);
        }
    }

    /// the honest bytes declared with one more input run as a different circuit
    function test_circuitDeclaredWithAnotherShapeIsRefused() public {
        bytes memory net = vm.parseJsonBytes(json, ".honest");
        uint256 wider = processor.tapeout(net, 19, 4);
        uint256 moreOut = processor.tapeout(net, 18, 5);
        vm.expectRevert(LaunchFactory.BadRule.selector);
        factory.launch("x", "x", SUPPLY, wider, address(0), START);
        vm.expectRevert(LaunchFactory.BadRule.selector);
        factory.launch("x", "x", SUPPLY, moreOut, address(0), START);
    }

    /// six gates that read as harmless with 18 inputs and deny every sell when declared with 19
    function test_pinCountHoneypotIsRefused() public {
        uint8[2][6] memory gates = [[0, 0], [20, 20], [2, 21], [1, 1], [1, 1], [1, 1]];
        bytes memory net;
        for (uint256 i = 0; i < 6; i++) {
            net = bytes.concat(net, abi.encodePacked(uint8(0), uint24(gates[i][0]), uint24(gates[i][1])));
        }
        uint256 pot = processor.tapeout(net, 19, 4);
        (, bytes memory buyOut) = processor.step(pot, hex"00", hex"000000");
        (, bytes memory sellOut) = processor.step(pot, hex"00", hex"010000");
        assertEq(uint8(buyOut[0]) & 1, 1);
        assertEq(uint8(sellOut[0]) & 1, 0);
        vm.expectRevert(LaunchFactory.BadRule.selector);
        factory.launch("x", "x", SUPPLY, pot, address(0), START);
    }

    function test_launcherCannotPickTheQuoteToken() public {
        LaunchToken mine = new LaunchToken("m", "m", 1e30, address(this));
        vm.expectRevert(LaunchFactory.BadQuote.selector);
        factory.launch("x", "x", SUPPLY, honest, address(mine), 0);
        vm.expectRevert(LaunchFactory.BadQuote.selector);
        factory.launchWithAuction("x", "x", SUPPLY, honest, address(mine), _params(SUPPLY / 2000, 1e12, 1000, 100));
    }

    function test_oversizedRuleIsRefused() public {
        bytes memory record = hex"00000002000003"; // NAND(in0, in1)
        bytes memory net;
        for (uint256 i = 0; i < 13; i++) {
            net = bytes.concat(record, net);
            record = net;
        }
        uint256 huge = processor.tapeout(net, 18, 4); // 4096 records
        factory.launch("x", "x", SUPPLY, huge, address(0), START);
        uint256 over = processor.tapeout(bytes.concat(net, hex"00000002000003"), 18, 4);
        vm.expectRevert(LaunchFactory.BadRule.selector);
        factory.launch("x", "x", SUPPLY, over, address(0), START);
    }

    function test_unseedablePricesAreRefused() public {
        // too dear per token unit, too cheap, and a supply whose liquidity would not fit a tick
        uint256[3] memory lot = [uint256(1), 1e30, 1e20];
        uint256[3] memory tick = [uint256(1e30), 1, 1e30];
        uint256[3] memory supply = [uint256(1e27), 1e33, 1e37];
        for (uint256 i = 0; i < 3; i++) {
            vm.expectRevert(LaunchFactory.BadPrice.selector);
            factory.launchWithAuction("A", "A", supply[i], honest, address(0), _params(lot[i], tick[i], 1, 1));
        }
    }

    /// Two bids with the largest deposit a bid can make. path % 3: 0 = a winner and an invalid bid that forfeits,
    /// 1 = nobody valid, 2 = nobody settles.
    function _bidSettleSeed(uint256 id, OpeningAuction au, LaunchToken q, uint256 tick, uint8 path) internal {
        uint256 deposit = ((1 << 20) - 1) * tick;
        q.approve(address(au), 2 * deposit);
        au.commit(1, deposit);
        au.commit(2, deposit);
        uint256[2] memory z;
        uint256[2][2] memory zz;
        if (path % 3 == 2) {
            vm.warp(au.getConfig().voidAt);
        } else {
            uint256 lots = au.getConfig().supplyLots;
            uint256 won = (path & 8 == 0 ? 4095 : 1) | ((lots > 255 ? 255 : lots) << 12) | VALID0;
            vm.warp(au.getConfig().commitEnd);
            au.settle(z, zz, z, path % 3 == 0 ? won : 0);
        }
        factory.seed(id);
        // everything owed to bidders is still there
        au.claim(0);
        au.claim(1);
    }

    /// whatever launchWithAuction accepts must be seedable, at the reserve and at the highest price
    function testFuzz_acceptedAuctionsAlwaysSeed(uint8 lotBits, uint8 tickBits, uint8 supplyBits, uint8 path) public
    {
        uint256 lot = 1 << bound(lotBits, 0, 120);
        uint256 tick = 1 << bound(tickBits, 0, 100);
        uint256 supply = (1 << bound(supplyBits, 12, 126));
        uint256 lots = supply / 2 / lot;
        vm.assume(lots > 0);
        if (lots > 4095) lots = 4095;
        LaunchToken q = _quote(path & 4 == 0 ? HIGH : LOW, type(uint256).max);
        try factory.launchWithAuction("A", "A", supply, honest, address(q), _params(lot, tick, lots, 1)) returns (
            uint256 id, address, address au
        ) {
            _bidSettleSeed(id, OpeningAuction(payable(au)), q, tick, path);
        } catch (bytes memory err) {
            assertEq(bytes4(err), LaunchFactory.BadPrice.selector);
        }
    }

    function _auction() internal returns (LaunchToken token, OpeningAuction auction) {
        uint256 t = block.timestamp;
        ILaunchFactory.AuctionParams memory a = ILaunchFactory.AuctionParams(
            SUPPLY / 2000, 1e12, 1000, 100, 100, 1000, t + 100, t + 100 + 10 minutes, t + 100 + 10 minutes + 1 days, t + VOID_AFTER
        );
        vm.prank(LAUNCHER);
        (, address tok, address au) = factory.launchWithAuction("A", "A", SUPPLY, honest, address(0), a);
        (token, auction) = (LaunchToken(tok), OpeningAuction(payable(au)));
    }

    function test_seedAtClearingPriceLocksProceeds() public {
        (LaunchToken token, OpeningAuction auction) = _auction();
        assertEq(token.balanceOf(address(auction)), SUPPLY / 2);
        assertEq(auction.getConfig().proverKey, PROVER_KEY);
        auction.commit{value: 200_000 * 1e12}(1, 200_000 * 1e12);
        vm.expectRevert();
        factory.seed(0);
        vm.warp(block.timestamp + 100);
        uint256[2] memory z;
        uint256[2][2] memory zz;
        auction.settle(z, zz, z, 150 | (uint256(200) << 12) | VALID0); // 200 lots at 150 ticks
        uint256 held = address(manager).balance;
        factory.seed(0);

        PoolKey memory key = _key(address(token));
        (uint160 sqrtPrice,,,) = manager.getSlot0(key.toId());
        // tokens per coin = lot / (price * tick)
        uint256 expected = (SUPPLY / 2000) / (150 * 1e12);
        assertApproxEqRel((uint256(sqrtPrice) * sqrtPrice) >> 192, expected, 0.001e18);
        assertLt(address(factory).balance, 1e6); // proceeds are in the pool
        assertLt(token.balanceOf(address(factory)), 1e15);
        assertEq(address(manager).balance - held, 200 * 150 * 1e12 - address(factory).balance);
        vm.expectRevert(LaunchFactory.AlreadyOpen.selector);
        factory.seed(0);
    }

    function test_seedAfterVoidOpensAtReserve() public {
        (LaunchToken token,) = _auction();
        vm.warp(block.timestamp + VOID_AFTER);
        factory.seed(0);
        (uint160 sqrtPrice,,,) = manager.getSlot0(_key(address(token)).toId());
        assertApproxEqRel((uint256(sqrtPrice) * sqrtPrice) >> 192, (SUPPLY / 2000) / (100 * 1e12), 0.001e18);
        // the half that was never sold is locked in the pool; only the unclaimed half stays in the auction
        assertGt(token.balanceOf(address(manager)), SUPPLY * 99 / 100);
    }
}

/// The same journeys against the PoolManager, processor and taped-out rules on X Layer testnet.
/// Run with XLAYER_TESTNET_FORK_RPC set; skipped otherwise.
contract LaunchForkTest is LaunchTest {
    string deployed;

    function setUp() public override {
        string memory rpc = vm.envOr("XLAYER_TESTNET_FORK_RPC", string(""));
        if (bytes(rpc).length == 0) vm.skip(true);
        vm.createSelectFork(rpc);
        deployed = vm.readFile("deployments/1952.json");
        super.setUp();
    }

    function _manager() internal view override returns (IPoolManager) {
        address live = vm.parseJsonAddress(deployed, ".PoolManager");
        assertGt(live.code.length, 0);
        return IPoolManager(live);
    }

    function _rules() internal override {
        processor = Processor(vm.parseJsonAddress(deployed, ".Processor"));
        honest = vm.parseJsonUint(deployed, ".honestCircuitId");
        trap = vm.parseJsonUint(deployed, ".trapCircuitId");
        assertEq(processor.netlist(honest), vm.parseJsonBytes(json, ".honest"));
        assertEq(processor.netlist(trap), vm.parseJsonBytes(json, ".trap"));
    }
}
