// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Feature schema 1, bit for bit the same as the checker's encoder.
/// Bits, LSB first: [0] isSell, [1..6] amount bucket, [7..11] age bucket, [12..17] volume bucket.
library RuleSchema {
    uint16 internal constant ID = 1;

    function encode(bool isSell, uint256 amount, uint256 age, uint256 volume, uint256 supply) internal pure returns (uint24) {
        return uint24((isSell ? 1 : 0) | (shareBucket(amount, supply) << 1) | (ageBucket(age) << 7) | (shareBucket(volume, supply) << 12));
    }

    function shareBucket(uint256 x, uint256 supply) internal pure returns (uint256) {
        return _min(_bitLength((x << 40) / supply), 63);
    }

    function ageBucket(uint256 secondsOld) internal pure returns (uint256) {
        return _min(_bitLength(secondsOld), 31);
    }

    function _bitLength(uint256 x) private pure returns (uint256 n) {
        for (uint256 s = 128; s != 0; s >>= 1) {
            if (x >> s != 0) {
                x >>= s;
                n += s;
            }
        }
        if (x != 0) n += 1;
    }

    function _min(uint256 a, uint256 b) private pure returns (uint256) {
        return a < b ? a : b;
    }
}
