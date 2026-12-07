// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ICircuits} from "./interfaces/ICircuits.sol";

/// Judges the card's claims about one rule state on every input, in a call that costs nothing. Each EVM word
/// carries 256 inputs, so the netlist is walked 1,024 times instead of 262,144. A caller asks once per state the
/// rule can reach, starting at 0; "the fee never rises" follows from the answers together: for every state s and
/// next state n, maxTier(n) <= minTier(s)[n].
/// This is a second evaluator of the netlist, not the processor's own; the tests hold the two to each other.
contract ForAll {
    uint256 internal constant N_IN = 18;
    ICircuits public immutable processor;

    constructor(ICircuits processor_) {
        processor = processor_;
    }

    /// `holds` bit 0: no sell is denied here; bit 1: no allowed swap pays a tier above `maxFeeTier`; bit 3: no buy
    /// in amount bucket `freeBucket` or below is denied. `maxTier` is 1 + the highest tier charged here (0 = nothing
    /// is allowed). `minTier[n]` is 1 + the lowest tier charged by a swap leading to state n (0 = none leads there).
    function verifyState(uint256 circuitId, uint8 state, uint8 maxFeeTier, uint8 freeBucket)
        external
        view
        returns (uint8 holds, uint8 maxTier, uint8[] memory minTier)
    {
        (uint32 nIn, uint32 nOut, uint32 nState,) = processor.circuitInfo(circuitId);
        require(nIn == N_IN && nOut == 4 && nState <= 8 && state < 1 << nState, "shape");
        Run memory r = _load(processor.netlist(circuitId), nState);
        r.le = _amountAtMost(freeBucket);
        r.minTier = new uint8[](1 << nState);
        holds = _state(r, state);
        if (r.maxTier > uint256(maxFeeTier) + 1) holds &= ~uint8(2);
        return (holds, r.maxTier, r.minTier);
    }

    struct Run {
        uint256[] gates; // per NAND: address of a << 128 | address of b << 64 | address of the result
        uint256[] latchD; // signal each latch takes
        uint256[] latchAt; // signal each latch is
        uint256 signals;
        uint256[] sig;
        uint256 le; // lanes whose amount bucket is at most freeBucket
        uint8[] minTier;
        uint8 maxTier;
        uint256 nState;
    }

    function _load(bytes memory net, uint256 nState) internal pure returns (Run memory r) {
        uint256[] memory gates = new uint256[](net.length / 4);
        r.latchD = new uint256[](nState);
        r.latchAt = new uint256[](nState);
        r.sig = new uint256[](2 + N_IN + net.length / 4);
        uint256 base;
        uint256[] memory sig = r.sig;
        assembly {
            base := add(sig, 32)
        }
        uint256 count;
        uint256 records;
        uint256 latches;
        for (uint256 p = 0; p < net.length; records++) {
            uint256 w;
            assembly {
                w := mload(add(add(net, 32), p))
            }
            uint256 self = 2 + N_IN + records;
            if (w >> 248 == 0) {
                uint256 a = (w >> 224) & 0xffffff;
                uint256 b = (w >> 200) & 0xffffff;
                require(a < self && b < self, "ref");
                gates[count++] = (base + a * 32) << 128 | (base + b * 32) << 64 | (base + self * 32);
                p += 7;
            } else {
                require(w >> 248 == 1, "opcode");
                r.latchAt[latches] = self;
                r.latchD[latches++] = (w >> 224) & 0xffffff;
                p += 4;
            }
        }
        require(latches == nState, "latches");
        for (uint256 k = 0; k < nState; k++) {
            require(r.latchD[k] < 2 + N_IN + records, "latch ref");
        }
        assembly {
            mstore(gates, count)
        }
        r.gates = gates;
        r.signals = 2 + N_IN + records;
        r.nState = nState;
        r.sig[1] = type(uint256).max;
        for (uint256 i = 0; i < 8; i++) {
            r.sig[2 + i] = _pattern(i);
        }
    }

    // lanes x in 0..255 whose bit i is set
    function _pattern(uint256 i) private pure returns (uint256 w) {
        uint256 half = 1 << i;
        w = ((1 << half) - 1) << half;
        for (uint256 width = 2 * half; width < 256; width *= 2) {
            w |= w << width;
        }
    }

    function _amountAtMost(uint256 bucket) private pure returns (uint256 mask) {
        for (uint256 x = 0; x < 256; x++) {
            if ((x >> 1) & 63 <= bucket) mask |= 1 << x;
        }
    }

    function _eval(uint256[] memory gates) internal pure {
        assembly {
            let p := add(gates, 32)
            for { let end := add(p, shl(5, mload(gates))) } lt(p, end) { p := add(p, 32) } {
                let g := mload(p)
                mstore(and(g, 0xffffffffffffffff), not(and(mload(shr(128, g)), mload(and(shr(64, g), 0xffffffffffffffff)))))
            }
        }
    }

    function _state(Run memory r, uint256 state) private pure returns (uint8 holds) {
        uint256 sell = r.sig[2];
        uint256 top = r.signals - 4;
        holds = 11;
        for (uint256 k = 0; k < r.nState; k++) {
            r.sig[r.latchAt[k]] = (state >> k) & 1 == 1 ? type(uint256).max : 0;
        }
        for (uint256 i = 8; i < N_IN; i++) {
            r.sig[2 + i] = 0;
        }
        for (uint256 chunk = 0; chunk < 1 << (N_IN - 8); chunk++) {
            // Gray code: each chunk differs from the last in one input word
            if (chunk != 0) {
                uint256 bit;
                while ((chunk >> bit) & 1 == 0) bit++;
                r.sig[10 + bit] = ~r.sig[10 + bit];
            }
            _eval(r.gates);
            uint256 allow = r.sig[top];
            if (sell & ~allow != 0) holds &= ~uint8(1);
            // amount bits are lanes 1..6, all inside the low byte
            if (~sell & r.le & ~allow != 0) holds &= ~uint8(8);
            if (allow != 0) _tiers(r, allow, top);
        }
    }

    // records, for the allowed lanes, the fee tiers charged on the way to each next state
    function _tiers(Run memory r, uint256 allow, uint256 top) private pure {
        uint256 f0 = r.sig[top + 1];
        uint256 f1 = r.sig[top + 2];
        uint256 f2 = r.sig[top + 3];
        uint256 n = r.nState;
        for (uint256 s = 0; s < 1 << n; s++) {
            uint256 lanes = allow;
            for (uint256 k = 0; k < n && lanes != 0; k++) {
                uint256 d = r.sig[r.latchD[k]];
                lanes &= (s >> k) & 1 == 1 ? d : ~d;
            }
            if (lanes == 0) continue;
            for (uint8 t = 0; t < 8; t++) {
                if (lanes & (t & 1 != 0 ? f0 : ~f0) & (t & 2 != 0 ? f1 : ~f1) & (t & 4 != 0 ? f2 : ~f2) == 0) continue;
                if (r.minTier[s] == 0 || t + 1 < r.minTier[s]) r.minTier[s] = t + 1;
                if (t + 1 > r.maxTier) r.maxTier = t + 1;
            }
        }
    }
}
