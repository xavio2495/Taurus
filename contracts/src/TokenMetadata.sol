// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {SSTORE2} from "solmate/src/utils/SSTORE2.sol";
import {LaunchFactory} from "./LaunchFactory.sol";

/// What a launcher says about their token, written once and never changed. None of it is checked: it is not
/// part of the card, and anyone showing it must treat it as untrusted text and bytes.
contract TokenMetadata {
    struct Meta {
        bool isSet;
        address image; // SSTORE2 pointer, zero when there is none
        string description;
        string website;
        string x;
    }

    LaunchFactory public immutable factory;
    mapping(uint256 => Meta) internal metas;

    event MetadataSet(uint256 indexed launchId, address indexed launcher);

    error NotLauncher();
    error AlreadySet();
    error TooLong();
    error NotWebP();
    error NotHttps();

    constructor(LaunchFactory factory_) {
        factory = factory_;
    }

    function set(uint256 launchId, string calldata description, bytes calldata image, string calldata website, string calldata x) external {
        if (msg.sender != factory.getLaunch(launchId).launcher) revert NotLauncher();
        Meta storage m = metas[launchId];
        if (m.isSet) revert AlreadySet();
        if (bytes(description).length > 280 || image.length > 16_384) revert TooLong();
        _requireLink(website);
        _requireLink(x);
        m.isSet = true;
        m.description = description;
        m.website = website;
        m.x = x;
        if (image.length != 0) {
            if (image.length < 12 || bytes4(image[0:4]) != "RIFF" || bytes4(image[8:12]) != "WEBP") revert NotWebP();
            m.image = SSTORE2.write(image);
        }
        emit MetadataSet(launchId, msg.sender);
    }

    function get(uint256 launchId)
        external
        view
        returns (bool isSet, string memory description, bytes memory image, string memory website, string memory x)
    {
        Meta storage m = metas[launchId];
        if (m.image != address(0)) image = SSTORE2.read(m.image);
        return (m.isSet, m.description, image, m.website, m.x);
    }

    // empty, or an https link: a page must never be handed a javascript: or data: address
    function _requireLink(string calldata link) private pure {
        bytes calldata b = bytes(link);
        if (b.length > 100) revert TooLong();
        if (b.length != 0 && (b.length < 8 || bytes8(b[0:8]) != "https://")) revert NotHttps();
    }
}
