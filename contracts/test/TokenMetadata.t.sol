// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {LaunchSetup} from "./Launch.t.sol";
import {TokenMetadata} from "../src/TokenMetadata.sol";

contract TokenMetadataTest is LaunchSetup {
    TokenMetadata meta;

    function setUp() public override {
        super.setUp();
        meta = new TokenMetadata(factory);
        _launch(honest); // launch 0, by LAUNCHER
    }

    function _webp(uint256 size) internal pure returns (bytes memory image) {
        image = new bytes(size);
        bytes12 head = "RIFF\x00\x00\x00\x00WEBP";
        for (uint256 i = 0; i < 12; i++) {
            image[i] = head[i];
        }
        image[size - 1] = 0x7f;
    }

    function _set(string memory description, bytes memory image, string memory website, string memory x) internal {
        vm.prank(LAUNCHER);
        meta.set(0, description, image, website, x);
    }

    function test_onceByTheLauncherAndReadBack() public {
        vm.expectRevert(TokenMetadata.NotLauncher.selector);
        meta.set(0, "x", "", "", "");
        bytes memory image = _webp(16_384);
        vm.expectEmit(address(meta));
        emit TokenMetadata.MetadataSet(0, LAUNCHER);
        _set("a demo coin", image, "https://example.org", "");
        (bool isSet, string memory d, bytes memory got, string memory site, string memory x) = meta.get(0);
        assertTrue(isSet);
        assertEq(d, "a demo coin");
        assertEq(got, image);
        assertEq(site, "https://example.org");
        assertEq(x, "");
        vm.expectRevert(TokenMetadata.AlreadySet.selector);
        _set("changed my mind", "", "", "");
    }

    function test_emptyImageAndUnsetLaunch() public {
        (bool isSet,, bytes memory image,,) = meta.get(0);
        assertFalse(isSet);
        assertEq(image.length, 0);
        _set("", "", "", "");
        (isSet,, image,,) = meta.get(0);
        assertTrue(isSet);
        assertEq(image.length, 0);
    }

    function test_limits() public {
        string memory long101 = string.concat("https://", string(new bytes(93)));
        vm.expectRevert(TokenMetadata.TooLong.selector);
        _set(string(new bytes(281)), "", "", "");
        vm.expectRevert(TokenMetadata.TooLong.selector);
        _set("", _webp(16_385), "", "");
        vm.expectRevert(TokenMetadata.TooLong.selector);
        _set("", "", long101, "");
        vm.expectRevert(TokenMetadata.NotHttps.selector);
        _set("", "", "javascript:alert(1)", "");
        vm.expectRevert(TokenMetadata.NotHttps.selector);
        _set("", "", "", "http://x");
        vm.expectRevert(TokenMetadata.NotWebP.selector);
        _set("", "<svg onload=alert(1)>", "", "");
    }
}
