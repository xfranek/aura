// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "forge-std/Test.sol";
import {EAS} from "@ethereum-attestation-service/eas-contracts/contracts/EAS.sol";
import {SchemaRegistry} from "@ethereum-attestation-service/eas-contracts/contracts/SchemaRegistry.sol";
import {ISchemaRegistry} from "@ethereum-attestation-service/eas-contracts/contracts/ISchemaRegistry.sol";
import {
    IEAS,
    AttestationRequest,
    AttestationRequestData,
    RevocationRequest,
    RevocationRequestData
} from "@ethereum-attestation-service/eas-contracts/contracts/IEAS.sol";
import {ISchemaResolver} from "@ethereum-attestation-service/eas-contracts/contracts/resolver/ISchemaResolver.sol";

import {MockXStock} from "../src/mocks/MockXStock.sol";
import {XPerxResolver} from "../src/XPerxResolver.sol";
import {XPerxVerifier} from "../src/XPerxVerifier.sol";

contract XPerxTest is Test {
    EAS public eas;
    SchemaRegistry public schemaRegistry;
    MockXStock public tslax;
    XPerxResolver public resolver;
    XPerxVerifier public verifier;

    bytes32 public schemaUID;

    address public admin = address(1);
    address public trustedAttester = address(4);
    address public user = address(2);
    address public other = address(3);

    string constant SCHEMA = "address token, uint256 minBalance, uint256 perkId, address wallet, uint256 minHoldDays";

    function setUp() public {
        // Deploy EAS infrastructure
        schemaRegistry = new SchemaRegistry();
        eas = new EAS(ISchemaRegistry(address(schemaRegistry)));

        // Deploy mock token
        tslax = new MockXStock("Tesla xStock", "TSLAx", 18);

        // Deploy resolver
        vm.prank(admin);
        resolver = new XPerxResolver(IEAS(address(eas)), admin, trustedAttester);

        // Register schema
        schemaUID = schemaRegistry.register(SCHEMA, ISchemaResolver(address(resolver)), true);

        // Deploy verifier
        verifier = new XPerxVerifier(IEAS(address(eas)), schemaUID, address(resolver));

        // Add TSLAx as supported token
        vm.prank(admin);
        resolver.addSupportedToken(address(tslax));

        // Mint 100 TSLAx to user
        tslax.mint(user, 100 ether);
    }

    // ── Helpers ──────────────────────────────────────

    function _createAttestation(address token, uint256 minBalance, uint256 perkId, address wallet, uint256 minHoldDays)
        internal
        returns (bytes32)
    {
        bytes memory data = abi.encode(token, minBalance, perkId, wallet, minHoldDays);

        AttestationRequest memory req = AttestationRequest({
            schema: schemaUID,
            data: AttestationRequestData({
                recipient: wallet,
                expirationTime: 0,
                revocable: true,
                refUID: bytes32(0),
                data: data,
                value: 0
            })
        });

        vm.prank(trustedAttester);
        return eas.attest(req);
    }

    // ── Test 1: Attestation succeeds with sufficient balance ─

    function test_attestation_succeeds_with_sufficient_balance() public {
        bytes32 uid = _createAttestation(
            address(tslax),
            50 ether, // min 50, user has 100
            1,
            user,
            7
        );

        assertTrue(uid != bytes32(0), "attestation UID should be non-zero");
    }

    // ── Test 2: Attestation fails with insufficient balance ──

    function test_attestation_fails_insufficient_balance() public {
        // User only has 100, trying to attest with min 200
        vm.expectRevert(abi.encodeWithSelector(XPerxResolver.InsufficientBalance.selector, 200 ether, 100 ether));
        _createAttestation(address(tslax), 200 ether, 1, user, 7);
    }

    // ── Test 3: Attestation fails with unsupported token ─────

    function test_attestation_fails_unsupported_token() public {
        MockXStock unsupported = new MockXStock("Fake", "FAKE", 18);
        unsupported.mint(user, 100 ether);

        vm.expectRevert(abi.encodeWithSelector(XPerxResolver.UnsupportedToken.selector, address(unsupported)));
        _createAttestation(address(unsupported), 50 ether, 1, user, 7);
    }

    // ── Test 4: Attestation fails with wallet mismatch ───────

    function test_attestation_fails_wallet_mismatch() public {
        // Encode wallet as `other` but recipient is `user`
        bytes memory data = abi.encode(
            address(tslax),
            50 ether,
            uint256(1),
            other, // wallet = other
            uint256(7)
        );

        AttestationRequest memory req = AttestationRequest({
            schema: schemaUID,
            data: AttestationRequestData({
                recipient: user, // recipient = user (mismatch!)
                expirationTime: 0,
                revocable: true,
                refUID: bytes32(0),
                data: data,
                value: 0
            })
        });

        vm.prank(trustedAttester);
        vm.expectRevert(abi.encodeWithSelector(XPerxResolver.WalletMismatch.selector, other, user));
        eas.attest(req);
    }

    // ── Test 5: Verification valid after attestation ─────────

    function test_verification_valid_after_attestation() public {
        bytes32 uid = _createAttestation(address(tslax), 50 ether, 1, user, 7);

        XPerxVerifier.VerificationResult memory result = verifier.verifyPerk(uid);

        assertTrue(result.valid, "should be valid");
        assertTrue(result.hasBalance, "should have balance");
        assertFalse(result.isRevoked, "should not be revoked");
        assertFalse(result.isExpired, "should not be expired");
        assertEq(result.currentBalance, 100 ether);
        assertEq(result.requiredBalance, 50 ether);
        assertEq(result.token, address(tslax));
        assertEq(result.wallet, user);
        assertEq(result.perkId, 1);
    }

    // ── Test 6: Verification invalid after token transfer ────

    function test_verification_invalid_after_transfer() public {
        bytes32 uid = _createAttestation(address(tslax), 50 ether, 1, user, 7);

        // Transfer all tokens away
        vm.prank(user);
        tslax.transfer(other, 100 ether);

        XPerxVerifier.VerificationResult memory result = verifier.verifyPerk(uid);

        assertFalse(result.valid, "should be invalid after transfer");
        assertFalse(result.hasBalance, "should not have balance");
        assertEq(result.currentBalance, 0);
    }

    // ── Test 7: Verification valid after buyback ─────────────

    function test_verification_valid_after_buyback() public {
        bytes32 uid = _createAttestation(address(tslax), 50 ether, 1, user, 7);

        // Transfer away
        vm.prank(user);
        tslax.transfer(other, 100 ether);

        // Verify invalid
        XPerxVerifier.VerificationResult memory mid = verifier.verifyPerk(uid);
        assertFalse(mid.valid, "should be invalid mid-transfer");

        // Transfer back (buyback)
        vm.prank(other);
        tslax.transfer(user, 100 ether);

        // Verify valid again
        XPerxVerifier.VerificationResult memory result = verifier.verifyPerk(uid);
        assertTrue(result.valid, "should be valid after buyback");
        assertTrue(result.hasBalance, "should have balance again");
        assertEq(result.currentBalance, 100 ether);
    }

    // ── Test 8: Verification invalid after revocation ────────

    function test_verification_invalid_after_revocation() public {
        bytes32 uid = _createAttestation(address(tslax), 50 ether, 1, user, 7);

        // Verify valid first
        XPerxVerifier.VerificationResult memory before = verifier.verifyPerk(uid);
        assertTrue(before.valid, "should be valid before revocation");

        // Revoke the attestation
        vm.prank(trustedAttester);
        eas.revoke(RevocationRequest({schema: schemaUID, data: RevocationRequestData({uid: uid, value: 0})}));

        // Verify invalid after revocation
        XPerxVerifier.VerificationResult memory result = verifier.verifyPerk(uid);
        assertFalse(result.valid, "should be invalid after revocation");
        assertTrue(result.isRevoked, "should be marked as revoked");
        assertTrue(result.hasBalance, "should still have balance (revoked, not transferred)");
    }

    function test_attestation_fails_for_untrusted_attester() public {
        bytes memory data = abi.encode(address(tslax), 50 ether, uint256(1), user, uint256(7));

        AttestationRequest memory req = AttestationRequest({
            schema: schemaUID,
            data: AttestationRequestData({
                recipient: user,
                expirationTime: 0,
                revocable: true,
                refUID: bytes32(0),
                data: data,
                value: 0
            })
        });

        vm.prank(user);
        vm.expectRevert(abi.encodeWithSelector(XPerxResolver.UnauthorizedAttester.selector, user));
        eas.attest(req);
    }
}
