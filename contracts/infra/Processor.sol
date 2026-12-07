// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {SSTORE2} from "solmate/src/utils/SSTORE2.sol";

/// Testnet stand-in for a TapeOut processor, written from the public netlist spec (TAP-02):
/// same selectors, netlist bytes, bit packing and eval/step results.
/// No transistors, fee or circuit NFT.
/// shortcut: REF records (calls into other circuits) are rejected, add them if a netlist ever needs one.
contract Processor {
    struct Circuit {
        uint32 nIn;
        uint32 nOut;
        uint32 nState;
        uint32 gates;
        uint32 size;
        address[] chunks;
    }

    uint256 private constant CHUNK = 24_000;
    uint256 private constant MAX = 65_536;

    mapping(uint256 => Circuit) private circuits;
    uint256 public nextId; // last assigned id; ids start at 1

    mapping(address => address[]) private staged;

    event TapedOut(uint256 indexed id, address indexed author);

    function tapeout(bytes calldata net, uint32 nIn, uint32 nOut) external returns (uint256 id) {
        require(nOut != 0, "no outputs");
        require(nIn <= MAX && nOut <= MAX, "too many pins");
        (uint256 records, uint256 latches) = _validate(net, nIn);
        require(records >= nOut, "too few signals for outputs");

        id = ++nextId;
        Circuit storage c = circuits[id];
        (c.nIn, c.nOut, c.nState, c.gates, c.size) = (nIn, nOut, uint32(latches), uint32(records), uint32(net.length));
        for (uint256 p; p < net.length; p += CHUNK) {
            c.chunks.push(SSTORE2.write(net[p:p + CHUNK > net.length ? net.length : p + CHUNK]));
        }
        emit TapedOut(id, msg.sender);
    }

    // Not part of the spec: nodes cap a transaction at 128 KB, so a larger netlist is sent in
    // parts and then taped out from them.
    function stage(bytes calldata part) external {
        require(part.length <= CHUNK, "part too large");
        staged[msg.sender].push(SSTORE2.write(part));
    }

    function tapeoutStaged(uint32 nIn, uint32 nOut) external returns (uint256 id) {
        address[] storage parts = staged[msg.sender];
        bytes memory net;
        for (uint256 i; i < parts.length; i++) {
            net = bytes.concat(net, SSTORE2.read(parts[i]));
        }
        delete staged[msg.sender];
        return this.tapeout(net, nIn, nOut);
    }

    function circuitInfo(uint256 id) external view returns (uint32, uint32, uint32, uint32) {
        Circuit storage c = _get(id);
        return (c.nIn, c.nOut, c.nState, c.gates);
    }

    function netlist(uint256 id) external view returns (bytes memory) {
        return _load(_get(id));
    }

    function eval(uint256 id, bytes calldata inputs) external view returns (bytes memory out) {
        Circuit storage c = _get(id);
        require(c.nState == 0, "has latch: use step");
        (, out) = _run(c, inputs[0:0], inputs);
    }

    function step(uint256 id, bytes calldata state, bytes calldata inputs)
        external
        view
        returns (bytes memory newState, bytes memory outputs)
    {
        return _run(_get(id), state, inputs);
    }

    function _get(uint256 id) private view returns (Circuit storage c) {
        c = circuits[id];
        require(c.nOut != 0, "no circuit");
    }

    // every record is NAND (0x00 a b) or LATCH (0x01 d); a NAND reads earlier signals, a LATCH may read any
    function _validate(bytes calldata net, uint256 nIn) private pure returns (uint256 records, uint256 latches) {
        uint256 maxD;
        uint256 p;
        while (p < net.length) {
            uint8 op = uint8(net[p]);
            require(op < 2, "bad opcode");
            require(p + (op == 0 ? 7 : 4) <= net.length, "truncated record");
            if (op == 0) {
                uint256 self = 2 + nIn + records;
                require(
                    uint24(bytes3(net[p + 1:p + 4])) < self && uint24(bytes3(net[p + 4:p + 7])) < self,
                    "NAND: future signal"
                );
                p += 7;
            } else {
                uint256 d = uint24(bytes3(net[p + 1:p + 4]));
                if (d > maxD) maxD = d;
                latches++;
                p += 4;
            }
            records++;
        }
        require(maxD < 2 + nIn + records, "LATCH d out of range");
    }

    function _load(Circuit storage c) private view returns (bytes memory net) {
        uint256 size = c.size;
        net = new bytes(size);
        uint256 n = c.chunks.length;
        for (uint256 i; i < n; i++) {
            address at = c.chunks[i];
            uint256 off = i * CHUNK;
            uint256 len = size - off > CHUNK ? CHUNK : size - off;
            assembly {
                extcodecopy(at, add(add(net, 32), off), 1, len)
            }
        }
    }

    // one beat; signals are one byte each in memory
    function _run(Circuit storage c, bytes calldata state, bytes calldata inputs)
        private
        view
        returns (bytes memory newState, bytes memory outputs)
    {
        bytes memory net = _load(c);
        bytes memory s = _signals(net, c.nIn, c.gates, state, inputs);
        newState = _nextState(net, s, c.gates, c.nState);
        uint256 nOut = c.nOut;
        outputs = new bytes((nOut + 7) / 8);
        for (uint256 i; i < nOut; i++) {
            if (s[s.length - nOut + i] != 0) _set(outputs, i);
        }
    }

    function _signals(bytes memory net, uint256 nIn, uint256 records, bytes calldata state, bytes calldata inputs)
        private
        pure
        returns (bytes memory s)
    {
        s = new bytes(2 + nIn + records);
        s[1] = 0x01;
        for (uint256 i; i < nIn; i++) {
            s[2 + i] = bytes1(_bit(inputs, i));
        }
        uint256 p;
        uint256 latch;
        for (uint256 i = 2 + nIn; i < s.length; i++) {
            uint256 w;
            assembly {
                w := mload(add(add(net, 32), p))
            }
            if (w >> 248 == 0) {
                assembly {
                    let sp := add(s, 32)
                    let a := byte(0, mload(add(sp, and(shr(224, w), 0xffffff))))
                    let b := byte(0, mload(add(sp, and(shr(200, w), 0xffffff))))
                    mstore8(add(sp, i), iszero(and(a, b)))
                }
                p += 7;
            } else {
                s[i] = bytes1(_bit(state, latch++));
                p += 4;
            }
        }
    }

    // each LATCH takes the value its d signal had in this beat
    function _nextState(bytes memory net, bytes memory s, uint256 records, uint256 nState)
        private
        pure
        returns (bytes memory next)
    {
        next = new bytes((nState + 7) / 8);
        if (nState == 0) return next;
        uint256 p;
        uint256 latch;
        for (uint256 i; i < records; i++) {
            if (net[p] == 0) {
                p += 7;
                continue;
            }
            uint256 w;
            assembly {
                w := mload(add(add(net, 32), p))
            }
            if (s[(w >> 224) & 0xffffff] != 0) _set(next, latch);
            latch++;
            p += 4;
        }
    }

    function _set(bytes memory data, uint256 i) private pure {
        data[i / 8] |= bytes1(uint8(1 << (i % 8)));
    }

    // bit i of an LSB-first byte string; bits past the end read as 0
    function _bit(bytes calldata data, uint256 i) private pure returns (uint8) {
        return i / 8 < data.length ? (uint8(data[i / 8]) >> (i % 8)) & 1 : 0;
    }
}
