// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {OpeningAuction} from "./OpeningAuction.sol";

/// Holds the auction's creation code, which would not fit inside the factory.
contract AuctionDeployer {
    function deploy(OpeningAuction.Config calldata config) external returns (OpeningAuction) {
        return new OpeningAuction(config);
    }
}
