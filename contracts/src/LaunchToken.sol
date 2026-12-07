// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "solmate/src/tokens/ERC20.sol";

/// A plain ERC-20: the whole supply is minted once, and there is no owner, mint, burn, pause or transfer fee.
contract LaunchToken is ERC20 {
    constructor(string memory name_, string memory symbol_, uint256 supply, address to) ERC20(name_, symbol_, 18) {
        _mint(to, supply);
    }
}
