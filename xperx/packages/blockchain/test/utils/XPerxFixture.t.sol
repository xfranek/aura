// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "forge-std/Test.sol";
import {EAS} from "@ethereum-attestation-service/eas-contracts/contracts/EAS.sol";
import {SchemaRegistry} from "@ethereum-attestation-service/eas-contracts/contracts/SchemaRegistry.sol";
import {ISchemaRegistry} from "@ethereum-attestation-service/eas-contracts/contracts/ISchemaRegistry.sol";
import {
    IEAS,
    AttestationRequest,
    AttestationRequestData
} from "@ethereum-attestation-service/eas-contracts/contracts/IEAS.sol";
import {ISchemaResolver} from "@ethereum-attestation-service/eas-contracts/contracts/resolver/ISchemaResolver.sol";

import {MockXStock} from "../../src/mocks/MockXStock.sol";
import {XPerxResolver} from "../../src/XPerxResolver.sol";
import {XPerxVerifier} from "../../src/XPerxVerifier.sol";

abstract contract XPerxFixture is Test {
    EAS internal eas;
    SchemaRegistry internal schemaRegistry;
    MockXStock internal tslax;
    XPerxResolver internal resolver;
    XPerxVerifier internal verifier;

    bytes32 internal schemaUID;
    bytes32 internal alternateSchemaUID;

    address internal admin = address(1);
    address internal trustedAttester = address(4);
    address internal user = address(2);
    address internal other = address(3);

    string internal constant SCHEMA =
        "address token, uint256 minBalance, uint256 perkId, address wallet, uint256 minHoldDays";

    function setUp() public virtual {
        schemaRegistry = new SchemaRegistry();
        eas = new EAS(ISchemaRegistry(address(schemaRegistry)));
        tslax = new MockXStock("Tesla xStock", "TSLAx", 18);

        vm.prank(admin);
        resolver = new XPerxResolver(IEAS(address(eas)), admin, trustedAttester);

        schemaUID = schemaRegistry.register(SCHEMA, ISchemaResolver(address(resolver)), true);

        alternateSchemaUID = schemaRegistry.register("string note", ISchemaResolver(address(0)), true);

        verifier = new XPerxVerifier(IEAS(address(eas)), schemaUID, address(resolver));

        vm.prank(admin);
        resolver.addSupportedToken(address(tslax));

        tslax.mint(user, 100 ether);
        tslax.mint(other, 100 ether);
    }

    function _request(
        bytes32 targetSchema,
        address token,
        uint256 minBalance,
        uint256 perkId,
        address wallet,
        uint256 minHoldDays,
        bool revocable,
        uint64 expirationTime,
        bytes memory rawData
    ) internal pure returns (AttestationRequest memory) {
        return AttestationRequest({
            schema: targetSchema,
            data: AttestationRequestData({
                recipient: wallet,
                expirationTime: expirationTime,
                revocable: revocable,
                refUID: bytes32(0),
                data: rawData.length == 0 ? abi.encode(token, minBalance, perkId, wallet, minHoldDays) : rawData,
                value: 0
            })
        });
    }

    function _trustedAttest(address token, uint256 minBalance, uint256 perkId, address wallet, uint256 minHoldDays)
        internal
        returns (bytes32)
    {
        AttestationRequest memory req =
            _request(schemaUID, token, minBalance, perkId, wallet, minHoldDays, true, 0, bytes(""));
        vm.prank(trustedAttester);
        return eas.attest(req);
    }

    function _trustedAttestWithExpiry(uint64 expirationTime) internal returns (bytes32) {
        AttestationRequest memory req =
            _request(schemaUID, address(tslax), 50 ether, 1, user, 7, true, expirationTime, bytes(""));
        vm.prank(trustedAttester);
        return eas.attest(req);
    }

    function _contains(string memory haystack, string memory needle) internal pure returns (bool) {
        bytes memory a = bytes(haystack);
        bytes memory b = bytes(needle);

        if (b.length == 0) return true;
        if (b.length > a.length) return false;

        for (uint256 i = 0; i <= a.length - b.length; i++) {
            bool matchFound = true;
            for (uint256 j = 0; j < b.length; j++) {
                if (a[i + j] != b[j]) {
                    matchFound = false;
                    break;
                }
            }
            if (matchFound) return true;
        }

        return false;
    }
}
