// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// The part of a TapeOut processor the rules use. Bits are packed LSB first.
interface ICircuits {
    function netlist(uint256 id) external view returns (bytes memory);
    function circuitInfo(uint256 id) external view returns (uint32 nIn, uint32 nOut, uint32 nState, uint32 gates);
    function step(uint256 id, bytes calldata state, bytes calldata inputs)
        external
        view
        returns (bytes memory newState, bytes memory outputs);
}
