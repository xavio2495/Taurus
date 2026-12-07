// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console} from "forge-std/Script.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {LaunchFactory} from "../src/LaunchFactory.sol";
import {RuleHook} from "../src/RuleHook.sol";
import {AuctionDeployer} from "../src/AuctionDeployer.sol";
import {IClearingVerifier} from "../src/OpeningAuction.sol";
import {ICircuits} from "../src/interfaces/ICircuits.sol";

/// env: DEPLOYER_KEY, POOL_MANAGER, PROCESSOR, PROTOCOL_SHARE_BPS,
/// PROVER_KEY (the prover's X25519 public key), QUOTE (the one token, besides the native coin, to price in). Optional: PROTOCOL (default: deployer), VERIFIER
/// (default: deploy the generated clearing verifier from src/generated).
contract DeployLaunch is Script {
    function run() external returns (LaunchFactory factory) {
        IPoolManager manager = IPoolManager(vm.envAddress("POOL_MANAGER"));
        ICircuits processor = ICircuits(vm.envAddress("PROCESSOR"));
        uint256 share = vm.envUint("PROTOCOL_SHARE_BPS");
        require(address(manager).code.length != 0 && address(processor).code.length != 0);

        uint256 key = vm.envUint("DEPLOYER_KEY");
        address sender = vm.addr(key);
        address protocol = vm.envOr("PROTOCOL", sender);
        address verifier = vm.envOr("VERIFIER", address(0));
        bytes32 proverKey = vm.envBytes32("PROVER_KEY");
        address[] memory quotes = new address[](1);
        quotes[0] = vm.envAddress("QUOTE");
        vm.startBroadcast(key);
        if (verifier == address(0)) {
            bytes memory code = vm.getCode("ClearingVerifier.sol:ClearingVerifier");
            assembly {
                verifier := create(0, add(code, 32), mload(code))
            }
        }
        require(verifier.code.length != 0, "no verifier");
        AuctionDeployer deployer = new AuctionDeployer();
        address at = vm.computeCreateAddress(sender, vm.getNonce(sender));
        bytes32 codeHash = keccak256(abi.encodePacked(type(RuleHook).creationCode, abi.encode(manager, processor, protocol, share)));
        uint256 salt;
        while (uint160(vm.computeCreate2Address(bytes32(salt), codeHash, at)) & 0x3fff != (1 << 13 | 1 << 6 | 1 << 2)) salt++;
        factory = new LaunchFactory(manager, processor, IClearingVerifier(verifier), deployer, proverKey, quotes, protocol, share, bytes32(salt));
        vm.stopBroadcast();

        console.log("factory", address(factory));
        console.log("hook", address(factory.hook()));
        console.log("verifier", verifier);
    }
}
