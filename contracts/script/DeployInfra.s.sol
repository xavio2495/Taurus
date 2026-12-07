// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Tape} from "./Tape.sol";
import {Processor} from "../infra/Processor.sol";
import {RelayHub} from "../infra/RelayHub.sol";

/// Deploys what X Layer testnet lacks. Run through script/deploy-infra.sh.
contract DeployInfra is Tape {
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3; // already on testnet

    string out;

    function run() external {
        require(block.chainid == 1952, "testnet only");
        require(PERMIT2.code.length != 0, "no Permit2");
        uint256 key = vm.envUint("DEPLOYER_KEY");
        address owner = vm.addr(key);
        vm.startBroadcast(key);

        Processor processor = new Processor();
        _add("Processor", address(processor));
        _record("honest", _tape(processor, "honest", 18, 4));
        _record("trap", _tape(processor, "trap", 18, 4));
        _record("clearing", _tape(processor, "clearing", 360, 156));
        _record("funding", _tape(processor, "funding", 40, 1));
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

    function _record(string memory name, uint256 id) private {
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
