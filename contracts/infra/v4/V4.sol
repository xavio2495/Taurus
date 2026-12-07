// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

// Compiled by the `v4` profile only: unmodified Uniswap v4 contracts for chains that lack them,
// plus a mintable token standing in for the stablecoin.
import {PoolManager} from "@uniswap/v4-core/src/PoolManager.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {StateView} from "v4-periphery/src/lens/StateView.sol";
import {MockERC20} from "solmate/src/test/utils/mocks/MockERC20.sol";
