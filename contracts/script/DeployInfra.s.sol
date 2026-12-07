// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Script.sol";
import {Processor} from "../infra/Processor.sol";
import {RelayHub} from "../infra/RelayHub.sol";

/// Deploys what X Layer testnet lacks. Run through script/deploy-infra.sh.
contract DeployInfra is Script {
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3; // already on testnet

    uint256 constant PART = 24_000;

    string out;

    function run() external {
        require(block.chainid == 1952, "testnet only");
        require(PERMIT2.code.length != 0, "no Permit2");
        uint256 key = vm.envUint("DEPLOYER_KEY");
        address owner = vm.addr(key);
        vm.startBroadcast(key);

        Processor processor = new Processor();
        _add("Processor", address(processor));
        _tape(processor, "honest", 18, 4);
        _tape(processor, "trap", 18, 4);
        _tape(processor, "clearing", 360, 140);
        _tape(processor, "funding", 40, 1);
        _add("RelayHub", address(new RelayHub()));

        _add("TestUSDT0", _v4("MockERC20", "MockERC20", abi.encode("Test USDT0", "tUSDT0", uint8(6))));
        address manager = _v4("PoolManager", "PoolManager", abi.encode(owner));
        _add("PoolManager", manager);
        _add("StateView", _v4("StateView", "StateView", abi.encode(manager)));
        // no position descriptor or wrapped native token
        _add(
            "PositionManager",
            _v4("PositionManager", "PositionManager", abi.encode(manager, PERMIT2, 300_000, address(0), address(0)))
        );
        _add("PoolSwapTest", _v4("PoolSwapTest", "PoolSwapTest", abi.encode(manager)));
        vm.stopBroadcast();

        _add("Permit2", PERMIT2);
        vm.writeJson(out, "deployments/1952.json");
    }

    function _tape(Processor processor, string memory name, uint32 nIn, uint32 nOut) private {
        bytes memory net = vm.parseBytes(vm.readFile(string.concat("netlists/", name, ".hex")));
        uint256 id;
        if (net.length <= PART) {
            id = processor.tapeout(net, nIn, nOut);
        } else {
            for (uint256 p; p < net.length; p += PART) {
                bytes memory part = new bytes(net.length - p < PART ? net.length - p : PART);
                for (uint256 i; i < part.length; i++) {
                    part[i] = net[p + i];
                }
                processor.stage(part);
            }
            id = processor.tapeoutStaged(nIn, nOut);
        }
        out = vm.serializeUint("root", string.concat(name, "CircuitId"), id);
    }

    function _add(string memory name, address at) private {
        out = vm.serializeAddress("root", name, at);
    }

    // artifacts built by the v4 profile
    function _v4(string memory file, string memory name, bytes memory args) private returns (address at) {
        bytes memory init = abi.encodePacked(vm.getCode(string.concat("out-v4/", file, ".sol/", name, ".json")), args);
        assembly {
            at := create(0, add(init, 32), mload(init))
        }
        require(at != address(0), name);
    }
}
