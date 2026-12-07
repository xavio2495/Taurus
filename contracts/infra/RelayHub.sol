// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Testnet stand-in for the TapeSend hub: the same `send`, `Sent`, `inboxCount` and `inboxPage`.
/// It is a permissionless relay: no circuit or container is needed, `circuits` and `tokenId` are
/// ignored and `from` is the calling address. No key registry or outbox reads.
contract RelayHub {
    struct Entry {
        address from;
        uint56 blockNumber;
        uint40 timestamp;
        bytes32 digest;
    }

    uint256 public constant MAX_PAYLOAD = 16_000;
    uint256 public constant MAX_PAGE = 200;

    mapping(bytes32 => Entry[]) private inbox;
    mapping(address => uint256) public outboxCount;

    event Sent(
        bytes32 indexed to,
        address indexed from,
        bytes32 indexed ref,
        uint256 inboxIndex,
        uint256 outboxIndex,
        bytes payload
    );

    error BadEndpoint();
    error EmptyPayload();
    error PayloadTooLarge(uint256 size, uint256 max);

    function send(address, uint256, bytes32 to, bytes32 ref, bytes calldata payload)
        external
        returns (uint256 inboxIndex)
    {
        // endpoint id = uint32(0) | uint64(chainId) | container
        uint256 id = uint256(to);
        if (id >> 224 != 0 || uint64(id >> 160) == 0 || uint160(id) == 0) revert BadEndpoint();
        if (payload.length == 0) revert EmptyPayload();
        if (payload.length > MAX_PAYLOAD) revert PayloadTooLarge(payload.length, MAX_PAYLOAD);

        inboxIndex = inbox[to].length;
        bytes32 digest = keccak256(abi.encodePacked(ref, keccak256(payload)));
        inbox[to].push(Entry(msg.sender, uint56(block.number), uint40(block.timestamp), digest));
        emit Sent(to, msg.sender, ref, inboxIndex, outboxCount[msg.sender]++, payload);
    }

    function inboxCount(bytes32 to) external view returns (uint256) {
        return inbox[to].length;
    }

    function inboxPage(bytes32 to, uint256 start, uint256 n) external view returns (Entry[] memory page) {
        uint256 count = inbox[to].length;
        if (start >= count) return page;
        if (n > MAX_PAGE) n = MAX_PAGE;
        if (n > count - start) n = count - start;
        page = new Entry[](n);
        for (uint256 i; i < n; i++) {
            page[i] = inbox[to][start + i];
        }
    }
}
