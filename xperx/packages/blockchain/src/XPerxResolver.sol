// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import {SchemaResolver} from "@ethereum-attestation-service/eas-contracts/contracts/resolver/SchemaResolver.sol";
import {IEAS, Attestation} from "@ethereum-attestation-service/eas-contracts/contracts/IEAS.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

interface IShareToken {
    function sharesOf(address account) external view returns (uint256);
}

interface IERC4626Like {
    function balanceOf(address account) external view returns (uint256);
    function convertToAssets(uint256 shares) external view returns (uint256);
}

/// @title XPerxResolver
/// @notice EAS Resolver that validates xStock token balance at attestation time.
///
/// Schema: "address token, uint256 minBalance, uint256 perkId, address wallet, uint256 minHoldDays"
///
/// Checks:
///   1. Token is in the supported list
///   2. Wallet in data matches attestation recipient
///   3. Effective balance >= minBalance
///   4. Attestation is revocable
contract XPerxResolver is SchemaResolver {
    enum BalanceMethod {
        BALANCE_OF,
        SHARES_OF
    }

    struct SourceConfig {
        bool configured;
        bool useVault;
        address vault;
        BalanceMethod balanceMethod;
    }

    mapping(address => bool) public supportedTokens;
    mapping(bytes32 => SourceConfig) private sourceConfigs;

    address public admin;
    address public pendingAdmin;
    address public trustedAttester;
    address public pendingTrustedAttester;

    event PerkValidated(address indexed wallet, address indexed token, uint256 perkId, uint256 balance);
    event SupportedTokenUpdated(address indexed token, bool supported);
    event SourceConfigUpdated(
        address indexed token,
        uint256 indexed perkId,
        bool useVault,
        address vault,
        BalanceMethod balanceMethod
    );
    event AdminTransferStarted(address indexed currentAdmin, address indexed pendingAdmin);
    event AdminTransferCancelled(address indexed currentAdmin, address indexed cancelledPendingAdmin);
    event AdminTransferred(address indexed previousAdmin, address indexed newAdmin);
    event TrustedAttesterUpdateStarted(address indexed currentTrustedAttester, address indexed pendingTrustedAttester);
    event TrustedAttesterUpdateCancelled(
        address indexed currentTrustedAttester, address indexed cancelledPendingTrustedAttester
    );
    event TrustedAttesterUpdated(address indexed previousTrustedAttester, address indexed newTrustedAttester);

    error UnsupportedToken(address token);
    error WalletMismatch(address expected, address actual);
    error InsufficientBalance(uint256 required, uint256 actual);
    error AttestationNotRevocable();
    error OnlyAdmin();
    error OnlyPendingAdmin();
    error OnlyPendingTrustedAttester();
    error UnauthorizedAttester(address attester);
    error ZeroAddress();
    error ZeroBalanceRequirement();
    error InvalidTokenContract(address token);
    error InvalidVaultContract(address vault);
    error TokenSupportUnchanged(address token, bool supported);

    function _requireAdmin() internal view {
        if (msg.sender != admin) revert OnlyAdmin();
    }

    constructor(IEAS eas, address _admin, address _trustedAttester) SchemaResolver(eas) {
        if (_admin == address(0) || _trustedAttester == address(0)) {
            revert ZeroAddress();
        }
        admin = _admin;
        trustedAttester = _trustedAttester;
    }

    function addSupportedToken(address token) external {
        _requireAdmin();
        _setSupportedToken(token, true);
    }

    function removeSupportedToken(address token) external {
        _requireAdmin();
        _setSupportedToken(token, false);
    }

    function setSourceConfig(
        address token,
        uint256 perkId,
        bool useVault,
        address vault,
        BalanceMethod balanceMethod
    ) external {
        _requireAdmin();
        if (token == address(0)) revert ZeroAddress();
        if (useVault) {
            if (vault == address(0)) revert ZeroAddress();
            if (vault.code.length == 0) revert InvalidVaultContract(vault);
        }

        sourceConfigs[_configKey(token, perkId)] = SourceConfig({
            configured: true,
            useVault: useVault,
            vault: vault,
            balanceMethod: balanceMethod
        });

        emit SourceConfigUpdated(token, perkId, useVault, vault, balanceMethod);
    }

    function getSourceConfig(address token, uint256 perkId)
        external
        view
        returns (bool configured, bool useVault, address vault, BalanceMethod balanceMethod)
    {
        SourceConfig memory config = sourceConfigs[_configKey(token, perkId)];
        return (config.configured, config.useVault, config.vault, config.balanceMethod);
    }

    function transferAdmin(address newAdmin) external {
        _requireAdmin();
        if (newAdmin == address(0)) revert ZeroAddress();
        pendingAdmin = newAdmin;
        emit AdminTransferStarted(admin, newAdmin);
    }

    function cancelAdminTransfer() external {
        _requireAdmin();
        address cancelledPendingAdmin = pendingAdmin;
        pendingAdmin = address(0);
        emit AdminTransferCancelled(admin, cancelledPendingAdmin);
    }

    function acceptAdmin() external {
        if (msg.sender != pendingAdmin) revert OnlyPendingAdmin();

        address previousAdmin = admin;
        admin = pendingAdmin;
        pendingAdmin = address(0);

        emit AdminTransferred(previousAdmin, admin);
    }

    function setTrustedAttester(address newTrustedAttester) external {
        _requireAdmin();
        if (newTrustedAttester == address(0)) revert ZeroAddress();
        pendingTrustedAttester = newTrustedAttester;
        emit TrustedAttesterUpdateStarted(trustedAttester, newTrustedAttester);
    }

    function cancelTrustedAttesterUpdate() external {
        _requireAdmin();
        address cancelledPendingTrustedAttester = pendingTrustedAttester;
        pendingTrustedAttester = address(0);
        emit TrustedAttesterUpdateCancelled(trustedAttester, cancelledPendingTrustedAttester);
    }

    function acceptTrustedAttester() external {
        if (msg.sender != pendingTrustedAttester) revert OnlyPendingTrustedAttester();

        address previousTrustedAttester = trustedAttester;
        trustedAttester = pendingTrustedAttester;
        pendingTrustedAttester = address(0);

        emit TrustedAttesterUpdated(previousTrustedAttester, trustedAttester);
    }

    function onAttest(Attestation calldata attestation, uint256 /* value */ ) internal override returns (bool) {
        if (attestation.attester != trustedAttester) {
            revert UnauthorizedAttester(attestation.attester);
        }

        (
            address token,
            uint256 minBalance,
            uint256 perkId,
            address wallet,
            /* minHoldDays */
        ) = abi.decode(attestation.data, (address, uint256, uint256, address, uint256));

        if (wallet == address(0) || attestation.recipient == address(0)) {
            revert ZeroAddress();
        }
        if (minBalance == 0) revert ZeroBalanceRequirement();
        if (!supportedTokens[token]) revert UnsupportedToken(token);

        if (wallet != attestation.recipient) {
            revert WalletMismatch(wallet, attestation.recipient);
        }

        uint256 currentBalance = _readEffectiveBalance(token, perkId, wallet);
        if (currentBalance < minBalance) {
            revert InsufficientBalance(minBalance, currentBalance);
        }

        if (!attestation.revocable) revert AttestationNotRevocable();

        emit PerkValidated(wallet, token, perkId, currentBalance);
        return true;
    }

    function onRevoke(Attestation calldata, /* attestation */ uint256 /* value */ )
        internal
        pure
        override
        returns (bool)
    {
        return true;
    }

    function _setSupportedToken(address token, bool supported) internal {
        if (token == address(0)) revert ZeroAddress();
        if (supported && token.code.length == 0) {
            revert InvalidTokenContract(token);
        }
        if (supportedTokens[token] == supported) {
            revert TokenSupportUnchanged(token, supported);
        }

        supportedTokens[token] = supported;
        emit SupportedTokenUpdated(token, supported);
    }

    function _readEffectiveBalance(address token, uint256 perkId, address wallet) internal view returns (uint256) {
        SourceConfig memory config = sourceConfigs[_configKey(token, perkId)];
        uint256 currentBalance =
            _readWalletBalance(token, wallet, config.configured ? config.balanceMethod : BalanceMethod.BALANCE_OF);

        if (config.configured && config.useVault) {
            currentBalance += _readVaultBalance(config.vault, wallet);
        }

        return currentBalance;
    }

    function _readWalletBalance(address token, address wallet, BalanceMethod balanceMethod)
        internal
        view
        returns (uint256)
    {
        if (balanceMethod == BalanceMethod.SHARES_OF) {
            try IShareToken(token).sharesOf(wallet) returns (uint256 sharesBalance) {
                return sharesBalance;
            } catch {
                return IERC20(token).balanceOf(wallet);
            }
        }

        return IERC20(token).balanceOf(wallet);
    }

    function _readVaultBalance(address vault, address wallet) internal view returns (uint256) {
        uint256 shares = IERC4626Like(vault).balanceOf(wallet);
        if (shares == 0) return 0;
        return IERC4626Like(vault).convertToAssets(shares);
    }

    function _configKey(address token, uint256 perkId) internal pure returns (bytes32) {
        return keccak256(abi.encode(token, perkId));
    }
}
