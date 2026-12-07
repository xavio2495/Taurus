// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Stands in for a TapeOut processor: NAND and LATCH netlists, 18 inputs, 4 outputs, bits LSB first.
contract MockProcessor {
    mapping(uint256 => bytes) public netlist;
    uint256 public count;

    function add(bytes calldata nl) external returns (uint256 id) {
        id = ++count;
        netlist[id] = nl;
    }

    function step(uint256 id, bytes calldata state, bytes calldata inputs)
        external
        view
        returns (bytes memory newState, bytes memory outputs)
    {
        bytes memory nl = netlist[id];
        require(nl.length != 0, "no circuit");
        uint8[] memory s = new uint8[](20 + nl.length / 4);
        uint256[] memory d = new uint256[](8);
        s[1] = 1;
        for (uint256 i = 0; i < 18; i++) s[2 + i] = (uint8(inputs[i / 8]) >> (i % 8)) & 1;
        uint256 n = 20;
        uint256 latches;
        for (uint256 p = 0; p < nl.length; n++) {
            if (nl[p] == 0) {
                s[n] = 1 - (s[_u24(nl, p + 1)] & s[_u24(nl, p + 4)]);
                p += 7;
            } else {
                s[n] = (uint8(state[0]) >> latches) & 1;
                d[latches++] = _u24(nl, p + 1);
                p += 4;
            }
        }
        uint8 next;
        for (uint256 k = 0; k < latches; k++) next |= s[d[k]] << uint8(k);
        uint8 out;
        for (uint256 j = 0; j < 4; j++) out |= s[n - 4 + j] << uint8(j);
        return (abi.encodePacked(next), abi.encodePacked(out));
    }

    function _u24(bytes memory b, uint256 i) private pure returns (uint256) {
        return (uint256(uint8(b[i])) << 16) | (uint256(uint8(b[i + 1])) << 8) | uint8(b[i + 2]);
    }
}
