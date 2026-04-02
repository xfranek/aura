// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import {IEAS, Attestation} from "@ethereum-attestation-service/eas-contracts/contracts/IEAS.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

interface IVerifierShareToken {
    function sharesOf(address account) external view returns (uint256);
}

interface IVerifierVault {
    function balanceOf(address account) external view returns (uint256);
    function convertToAssets(uint256 shares) external view returns (uint256);
}

interface IXPerxResolverConfig {
    function getSourceConfig(address token, uint256 perkId)
        external
        view
        returns (bool configured, bool useVault, address vault, uint8 balanceMethod);
}

/// @title XPerxVerifier
/// @notice View-only contract for live verification of xPerx perk attestations.
///
/// Every call to verifyPerk() does a fresh balance check on-chain. Configured perks
/// can validate either wallet-only holdings or wallet + vault underlying assets.
contract XPerxVerifier {
    IEAS public immutable eas;
    bytes32 public immutable schemaUID;
    IXPerxResolverConfig public immutable resolver;

    struct VerificationResult {
        bool valid;
        uint256 currentBalance;
        uint256 requiredBalance;
        address token;
        address wallet;
        uint256 perkId;
        bool isRevoked;
        bool isExpired;
        bool hasBalance;
    }

    struct SafeVerificationResult {
        bool attestationFound;
        bool schemaMatched;
        VerificationResult verification;
    }

    error InvalidAttestation();
    error WrongSchema();
    error ZeroAddress();
    error ZeroSchema();

    constructor(IEAS _eas, bytes32 _schemaUID, address _resolver) {
        if (address(_eas) == address(0)) revert ZeroAddress();
        if (_schemaUID == bytes32(0)) revert ZeroSchema();
        if (_resolver == address(0)) revert ZeroAddress();

        eas = _eas;
        schemaUID = _schemaUID;
        resolver = IXPerxResolverConfig(_resolver);
    }

    function verifyPerk(bytes32 attestationUID) external view returns (VerificationResult memory result) {
        return _verifyPerk(attestationUID);
    }

    function tryVerifyPerk(bytes32 attestationUID) public view returns (SafeVerificationResult memory result) {
        Attestation memory att = eas.getAttestation(attestationUID);

        if (att.time == 0) {
            return result;
        }

        result.attestationFound = true;
        if (att.schema != schemaUID) {
            return result;
        }

        result.schemaMatched = true;
        result.verification = _buildVerificationResult(att);
    }

    function batchVerify(bytes32[] calldata attestationUIDs)
        external
        view
        returns (VerificationResult[] memory results)
    {
        results = new VerificationResult[](attestationUIDs.length);
        for (uint256 i = 0; i < attestationUIDs.length; i++) {
            results[i] = _verifyPerk(attestationUIDs[i]);
        }
    }

    function batchVerifySafe(bytes32[] calldata attestationUIDs)
        external
        view
        returns (SafeVerificationResult[] memory results)
    {
        results = new SafeVerificationResult[](attestationUIDs.length);
        for (uint256 i = 0; i < attestationUIDs.length; i++) {
            results[i] = tryVerifyPerk(attestationUIDs[i]);
        }
    }

    function _verifyPerk(bytes32 attestationUID) internal view returns (VerificationResult memory result) {
        Attestation memory att = eas.getAttestation(attestationUID);

        if (att.time == 0) revert InvalidAttestation();
        if (att.schema != schemaUID) revert WrongSchema();

        return _buildVerificationResult(att);
    }

    function _buildVerificationResult(Attestation memory att)
        internal
        view
        returns (VerificationResult memory result)
    {
        (
            address token,
            uint256 minBalance,
            uint256 perkId,
            address wallet,
            /* minHoldDays */
        ) = abi.decode(att.data, (address, uint256, uint256, address, uint256));

        result.token = token;
        result.wallet = wallet;
        result.perkId = perkId;
        result.requiredBalance = minBalance;

        result.isRevoked = att.revocationTime != 0;
        result.isExpired = (att.expirationTime != 0 && att.expirationTime < block.timestamp);

        result.currentBalance = _readEffectiveBalance(token, perkId, wallet);
        result.hasBalance = result.currentBalance >= minBalance;

        result.valid = result.hasBalance && !result.isRevoked && !result.isExpired;
    }

    function _readEffectiveBalance(address token, uint256 perkId, address wallet) internal view returns (uint256) {
        (bool configured, bool useVault, address vault, uint8 balanceMethod) = resolver.getSourceConfig(token, perkId);

        uint256 currentBalance = _readWalletBalance(token, wallet, configured ? balanceMethod : 0);
        if (configured && useVault) {
            currentBalance += _readVaultBalance(vault, wallet);
        }

        return currentBalance;
    }

    function _readWalletBalance(address token, address wallet, uint8 balanceMethod) internal view returns (uint256) {
        if (balanceMethod == 1) {
            try IVerifierShareToken(token).sharesOf(wallet) returns (uint256 sharesBalance) {
                return sharesBalance;
            } catch {
                return IERC20(token).balanceOf(wallet);
            }
        }

        return IERC20(token).balanceOf(wallet);
    }

    function _readVaultBalance(address vault, address wallet) internal view returns (uint256) {
        uint256 shares = IVerifierVault(vault).balanceOf(wallet);
        if (shares == 0) return 0;
        return IVerifierVault(vault).convertToAssets(shares);
    }
}
