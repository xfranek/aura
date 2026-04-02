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

import {MockXStock} from "../src/mocks/MockXStock.sol";
import {XPerxResolver} from "../src/XPerxResolver.sol";
import {XPerxVerifier} from "../src/XPerxVerifier.sol";

/// @notice Simulates a flashloan-style attack: attacker temporarily holds tokens,
/// creates an attestation, then returns the tokens — all conceptually in one tx.
contract FlashloanAttackTest is Test {
    EAS public eas;
    SchemaRegistry public schemaRegistry;
    MockXStock public tslax;
    XPerxResolver public resolver;
    XPerxVerifier public verifier;
    bytes32 public schemaUID;

    address public admin = address(1);
    address public trustedAttester = address(2);
    address public attacker = address(0xBEEF);
    address public lender = address(0xCAFE);

    string constant SCHEMA = "address token, uint256 minBalance, uint256 perkId, address wallet, uint256 minHoldDays";

    function setUp() public {
        schemaRegistry = new SchemaRegistry();
        eas = new EAS(ISchemaRegistry(address(schemaRegistry)));
        tslax = new MockXStock("Tesla xStock", "TSLAx", 18);

        vm.prank(admin);
        resolver = new XPerxResolver(IEAS(address(eas)), admin, trustedAttester);

        schemaUID = schemaRegistry.register(SCHEMA, ISchemaResolver(address(resolver)), true);

        verifier = new XPerxVerifier(IEAS(address(eas)), schemaUID, address(resolver));

        vm.prank(admin);
        resolver.addSupportedToken(address(tslax));

        // Lender holds 1000 TSLAx (simulates a lending pool)
        tslax.mint(lender, 1000 ether);
    }

    /// @notice Proves: flashloan holder cannot self-issue after trusted attester hardening.
    function test_flashloan_attacker_cannot_self_attest() public {
        vm.prank(lender);
        tslax.transfer(attacker, 100 ether);

        assertEq(tslax.balanceOf(attacker), 100 ether);

        // Step 2: Attacker calls EAS.attest() DIRECTLY (bypasses backend entirely)
        bytes memory data = abi.encode(
            address(tslax),
            50 ether, // minBalance
            uint256(1), // perkId
            attacker, // wallet
            uint256(0) // minHoldDays — attacker sets 0 to bypass
        );

        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(XPerxResolver.UnauthorizedAttester.selector, attacker));
        eas.attest(
            AttestationRequest({
                schema: schemaUID,
                data: AttestationRequestData({
                    recipient: attacker,
                    expirationTime: 0,
                    revocable: true,
                    refUID: bytes32(0),
                    data: data,
                    value: 0
                })
            })
        );
    }

    /// @notice Proves: attacker cannot bypass holding period by self-supplying minHoldDays=0.
    function test_attacker_cannot_bypass_holding_period_by_self_attesting() public {
        tslax.mint(attacker, 100 ether);

        // Attacker creates attestation with minHoldDays=0
        // The resolver does NOT enforce holding period on-chain — only backend does
        bytes memory data = abi.encode(
            address(tslax),
            50 ether,
            uint256(1),
            attacker,
            uint256(0) // minHoldDays = 0, bypassing the 7-day requirement
        );

        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(XPerxResolver.UnauthorizedAttester.selector, attacker));
        eas.attest(
            AttestationRequest({
                schema: schemaUID,
                data: AttestationRequestData({
                    recipient: attacker,
                    expirationTime: 0,
                    revocable: true,
                    refUID: bytes32(0),
                    data: data,
                    value: 0
                })
            })
        );
    }

    /// @notice Proves: unauthorized holders can no longer create rogue xPerx attestations.
    function test_only_trusted_attester_can_attest() public {
        address randomUser = address(0xDEAD);
        tslax.mint(randomUser, 100 ether);

        bytes memory data = abi.encode(address(tslax), 50 ether, uint256(1), randomUser, uint256(0));

        vm.prank(randomUser);
        vm.expectRevert(abi.encodeWithSelector(XPerxResolver.UnauthorizedAttester.selector, randomUser));
        eas.attest(
            AttestationRequest({
                schema: schemaUID,
                data: AttestationRequestData({
                    recipient: randomUser,
                    expirationTime: 0,
                    revocable: true,
                    refUID: bytes32(0),
                    data: data,
                    value: 0
                })
            })
        );
    }
}
