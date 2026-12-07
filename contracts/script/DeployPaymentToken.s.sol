// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {PaymentToken} from "../src/PaymentToken.sol";

/// env: DEPLOYER_KEY
contract DeployPaymentToken is Script {
    function run() external {
        vm.startBroadcast(vm.envUint("DEPLOYER_KEY"));
        PaymentToken token = new PaymentToken();
        vm.stopBroadcast();
        console.log("token", address(token));
    }
}
