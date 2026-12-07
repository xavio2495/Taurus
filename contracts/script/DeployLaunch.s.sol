// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console} from "forge-std/Script.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {LaunchFactory} from "../src/LaunchFactory.sol";
import {RuleHook} from "../src/RuleHook.sol";
import {AuctionDeployer} from "../src/AuctionDeployer.sol";
import {IClearingVerifier} from "../src/OpeningAuction.sol";
import {ICircuits} from "../src/interfaces/ICircuits.sol";

/// env: POOL_MANAGER, PROCESSOR, VERIFIER, PROTOCOL, PROTOCOL_SHARE_BPS
contract DeployLaunch is Script {
    function run() external returns (LaunchFactory factory) {
        IPoolManager manager = IPoolManager(vm.envAddress("POOL_MANAGER"));
        ICircuits processor = ICircuits(vm.envAddress("PROCESSOR"));
        IClearingVerifier verifier = IClearingVerifier(vm.envAddress("VERIFIER"));
        address protocol = vm.envAddress("PROTOCOL");
        uint256 share = vm.envUint("PROTOCOL_SHARE_BPS");
        require(address(manager).code.length != 0 && address(processor).code.length != 0 && address(verifier).code.length != 0);

        vm.startBroadcast();
        AuctionDeployer deployer = new AuctionDeployer();
        (, address sender,) = vm.readCallers();
        address at = vm.computeCreateAddress(sender, vm.getNonce(sender));
        bytes32 codeHash = keccak256(abi.encodePacked(type(RuleHook).creationCode, abi.encode(manager, processor, protocol, share)));
        uint256 salt;
        while (uint160(vm.computeCreate2Address(bytes32(salt), codeHash, at)) & 0x3fff != (1 << 13 | 1 << 6 | 1 << 2)) salt++;
        factory = new LaunchFactory(manager, processor, verifier, deployer, protocol, share, bytes32(salt));
        vm.stopBroadcast();

        console.log("factory", address(factory));
        console.log("hook", address(factory.hook()));
    }
}
