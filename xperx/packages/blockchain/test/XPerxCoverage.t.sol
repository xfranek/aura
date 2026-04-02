// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import {
    IEAS,
    AttestationRequest,
    RevocationRequest,
    RevocationRequestData
} from "@ethereum-attestation-service/eas-contracts/contracts/IEAS.sol";

import {XPerxFixture} from "./utils/XPerxFixture.t.sol";
import {XPerxResolver} from "../src/XPerxResolver.sol";
import {XPerxVerifier} from "../src/XPerxVerifier.sol";
import {MockXStock} from "../src/mocks/MockXStock.sol";

contract XPerxCoverageTest is XPerxFixture {
    function test_constructor_reverts_on_zero_admin() public {
        vm.expectRevert(XPerxResolver.ZeroAddress.selector);
        new XPerxResolver(IEAS(address(eas)), address(0), trustedAttester);
    }

    function test_constructor_reverts_on_zero_eas() public {
        vm.expectRevert();
        new XPerxResolver(IEAS(address(0)), admin, trustedAttester);
    }

    function test_constructor_reverts_on_zero_trusted_attester() public {
        vm.expectRevert(XPerxResolver.ZeroAddress.selector);
        new XPerxResolver(IEAS(address(eas)), admin, address(0));
    }

    function test_only_admin_can_manage_supported_tokens() public {
        MockXStock newToken = new MockXStock("Apple xStock", "AAPLx", 6);

        vm.prank(user);
        vm.expectRevert(XPerxResolver.OnlyAdmin.selector);
        resolver.addSupportedToken(address(newToken));

        vm.prank(user);
        vm.expectRevert(XPerxResolver.OnlyAdmin.selector);
        resolver.removeSupportedToken(address(tslax));
    }

    function test_admin_can_transfer_admin_role() public {
        MockXStock newToken = new MockXStock("Apple xStock", "AAPLx", 6);

        vm.prank(admin);
        resolver.transferAdmin(other);

        assertEq(resolver.admin(), admin, "admin should not transfer until accepted");
        assertEq(resolver.pendingAdmin(), other, "pending admin should be tracked");

        vm.prank(admin);
        vm.expectRevert(XPerxResolver.OnlyPendingAdmin.selector);
        resolver.acceptAdmin();

        vm.prank(other);
        resolver.acceptAdmin();

        assertEq(resolver.admin(), other, "admin transfer should persist");
        assertEq(resolver.pendingAdmin(), address(0), "pending admin should clear after acceptance");

        vm.prank(admin);
        vm.expectRevert(XPerxResolver.OnlyAdmin.selector);
        resolver.addSupportedToken(address(newToken));

        vm.prank(other);
        resolver.addSupportedToken(address(newToken));
        assertTrue(resolver.supportedTokens(address(newToken)), "new admin should manage token allowlist");
    }

    function test_admin_can_cancel_pending_admin_transfer() public {
        vm.prank(admin);
        resolver.transferAdmin(other);

        vm.prank(admin);
        resolver.cancelAdminTransfer();

        assertEq(resolver.admin(), admin, "admin should remain unchanged");
        assertEq(resolver.pendingAdmin(), address(0), "pending admin should clear on cancellation");

        vm.prank(other);
        vm.expectRevert(XPerxResolver.OnlyPendingAdmin.selector);
        resolver.acceptAdmin();
    }

    function test_admin_can_rotate_trusted_attester() public {
        AttestationRequest memory req = _request(schemaUID, address(tslax), 50 ether, 1, user, 7, true, 0, bytes(""));

        vm.prank(admin);
        resolver.setTrustedAttester(other);

        assertEq(resolver.trustedAttester(), trustedAttester, "trusted attester should not rotate until accepted");
        assertEq(resolver.pendingTrustedAttester(), other, "pending trusted attester should be tracked");

        vm.prank(trustedAttester);
        bytes32 oldUid = eas.attest(req);
        assertTrue(oldUid != bytes32(0), "current trusted attester should remain valid until acceptance");

        vm.prank(other);
        resolver.acceptTrustedAttester();

        assertEq(resolver.trustedAttester(), other, "trusted attester should rotate after acceptance");
        assertEq(
            resolver.pendingTrustedAttester(), address(0), "pending trusted attester should clear after acceptance"
        );

        vm.prank(trustedAttester);
        vm.expectRevert(abi.encodeWithSelector(XPerxResolver.UnauthorizedAttester.selector, trustedAttester));
        eas.attest(req);

        vm.prank(other);
        bytes32 uid = eas.attest(req);
        assertTrue(uid != bytes32(0), "new trusted attester should work");
    }

    function test_admin_can_cancel_pending_trusted_attester_update() public {
        vm.prank(admin);
        resolver.setTrustedAttester(other);

        vm.prank(admin);
        resolver.cancelTrustedAttesterUpdate();

        assertEq(resolver.trustedAttester(), trustedAttester, "trusted attester should remain unchanged");
        assertEq(resolver.pendingTrustedAttester(), address(0), "pending trusted attester should clear on cancellation");

        vm.prank(other);
        vm.expectRevert(XPerxResolver.OnlyPendingTrustedAttester.selector);
        resolver.acceptTrustedAttester();
    }

    function test_token_management_reverts_for_zero_address() public {
        vm.prank(admin);
        vm.expectRevert(XPerxResolver.ZeroAddress.selector);
        resolver.addSupportedToken(address(0));

        vm.prank(admin);
        vm.expectRevert(XPerxResolver.ZeroAddress.selector);
        resolver.setTrustedAttester(address(0));

        vm.prank(admin);
        vm.expectRevert(XPerxResolver.ZeroAddress.selector);
        resolver.transferAdmin(address(0));
    }

    function test_add_supported_token_reverts_for_non_contract_address() public {
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(XPerxResolver.InvalidTokenContract.selector, user));
        resolver.addSupportedToken(user);
    }

    function test_token_management_reverts_for_noop_state_changes() public {
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(XPerxResolver.TokenSupportUnchanged.selector, address(tslax), true));
        resolver.addSupportedToken(address(tslax));

        MockXStock newToken = new MockXStock("Apple xStock", "AAPLx", 6);

        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(XPerxResolver.TokenSupportUnchanged.selector, address(newToken), false));
        resolver.removeSupportedToken(address(newToken));
    }

    function test_remove_supported_token_disables_future_attestations() public {
        vm.prank(admin);
        resolver.removeSupportedToken(address(tslax));

        vm.expectRevert(abi.encodeWithSelector(XPerxResolver.UnsupportedToken.selector, address(tslax)));
        _trustedAttest(address(tslax), 50 ether, 1, user, 7);
    }

    function test_attestation_fails_when_not_revocable() public {
        AttestationRequest memory req = _request(schemaUID, address(tslax), 50 ether, 1, user, 7, false, 0, bytes(""));

        vm.prank(trustedAttester);
        vm.expectRevert(XPerxResolver.AttestationNotRevocable.selector);
        eas.attest(req);
    }

    function test_attestation_fails_for_zero_balance_requirement() public {
        AttestationRequest memory req = _request(schemaUID, address(tslax), 0, 1, user, 7, true, 0, bytes(""));

        vm.prank(trustedAttester);
        vm.expectRevert(XPerxResolver.ZeroBalanceRequirement.selector);
        eas.attest(req);
    }

    function test_attestation_fails_for_zero_recipient() public {
        AttestationRequest memory req =
            _request(schemaUID, address(tslax), 50 ether, 1, address(0), 7, true, 0, bytes(""));

        vm.prank(trustedAttester);
        vm.expectRevert(XPerxResolver.ZeroAddress.selector);
        eas.attest(req);
    }

    function test_verifier_reverts_for_invalid_uid() public {
        vm.expectRevert(XPerxVerifier.InvalidAttestation.selector);
        verifier.verifyPerk(bytes32(uint256(999)));
    }

    function test_verifier_constructor_reverts_for_zero_inputs() public {
        vm.expectRevert(XPerxVerifier.ZeroAddress.selector);
        new XPerxVerifier(IEAS(address(0)), schemaUID, address(resolver));

        vm.expectRevert(XPerxVerifier.ZeroSchema.selector);
        new XPerxVerifier(IEAS(address(eas)), bytes32(0), address(resolver));

        vm.expectRevert(XPerxVerifier.ZeroAddress.selector);
        new XPerxVerifier(IEAS(address(eas)), schemaUID, address(0));
    }

    function test_verifier_reverts_for_wrong_schema() public {
        AttestationRequest memory req =
            _request(alternateSchemaUID, address(0), 0, 0, user, 0, true, 0, abi.encode("hello"));

        vm.prank(trustedAttester);
        bytes32 uid = eas.attest(req);

        vm.expectRevert(XPerxVerifier.WrongSchema.selector);
        verifier.verifyPerk(uid);
    }

    function test_verifier_flags_expired_attestations() public {
        bytes32 uid = _trustedAttestWithExpiry(uint64(block.timestamp + 1 days));

        vm.warp(block.timestamp + 2 days);

        XPerxVerifier.VerificationResult memory result = verifier.verifyPerk(uid);
        assertTrue(result.isExpired, "expected attestation to expire");
        assertFalse(result.valid, "expired attestation must not verify");
    }

    function test_batch_verify_returns_results_for_each_uid() public {
        bytes32 activeUid = _trustedAttest(address(tslax), 50 ether, 1, user, 7);
        bytes32 revokedUid = _trustedAttest(address(tslax), 50 ether, 2, other, 7);

        vm.prank(trustedAttester);
        eas.revoke(RevocationRequest({schema: schemaUID, data: RevocationRequestData({uid: revokedUid, value: 0})}));

        bytes32[] memory uids = new bytes32[](2);
        uids[0] = activeUid;
        uids[1] = revokedUid;

        XPerxVerifier.VerificationResult[] memory results = verifier.batchVerify(uids);

        assertEq(results.length, 2, "batch length mismatch");
        assertTrue(results[0].valid, "first attestation should be valid");
        assertTrue(results[1].isRevoked, "second attestation should be revoked");
        assertFalse(results[1].valid, "revoked attestation must not verify");
    }

    function test_batch_verify_safe_handles_missing_and_wrong_schema_uids() public {
        bytes32 activeUid = _trustedAttest(address(tslax), 50 ether, 1, user, 7);

        AttestationRequest memory wrongSchemaReq =
            _request(alternateSchemaUID, address(0), 0, 0, user, 0, true, 0, abi.encode("hello"));
        vm.prank(trustedAttester);
        bytes32 wrongSchemaUid = eas.attest(wrongSchemaReq);

        bytes32[] memory uids = new bytes32[](3);
        uids[0] = activeUid;
        uids[1] = bytes32(uint256(999));
        uids[2] = wrongSchemaUid;

        XPerxVerifier.SafeVerificationResult[] memory results = verifier.batchVerifySafe(uids);

        assertEq(results.length, 3, "batch length mismatch");

        assertTrue(results[0].attestationFound, "active attestation should exist");
        assertTrue(results[0].schemaMatched, "active attestation schema should match");
        assertTrue(results[0].verification.valid, "active attestation should verify");

        assertFalse(results[1].attestationFound, "missing attestation should not exist");
        assertFalse(results[1].schemaMatched, "missing attestation cannot match schema");
        assertFalse(results[1].verification.valid, "missing attestation cannot verify");

        assertTrue(results[2].attestationFound, "wrong-schema attestation should exist");
        assertFalse(results[2].schemaMatched, "wrong-schema attestation should be flagged");
        assertFalse(results[2].verification.valid, "wrong-schema attestation should not verify");
    }

    function test_try_verify_perk_directly_handles_missing_uid() public view {
        XPerxVerifier.SafeVerificationResult memory result = verifier.tryVerifyPerk(bytes32(uint256(999)));

        assertFalse(result.attestationFound, "missing attestation should not exist");
        assertFalse(result.schemaMatched, "missing attestation should not match schema");
        assertFalse(result.verification.valid, "missing attestation should not verify");
    }

    function test_mock_token_exposes_decimals_and_burns_balance() public {
        assertEq(tslax.decimals(), 18, "unexpected decimals");

        vm.prank(user);
        tslax.burn(25 ether);

        assertEq(tslax.balanceOf(user), 75 ether, "burn should reduce balance");
    }
}
