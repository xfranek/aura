// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IPriceOracle} from "euler-vault-kit/interfaces/IPriceOracle.sol";

/// @title MockPriceOracle
/// @notice Admin-settable price oracle implementing Euler v2's IPriceOracle interface.
/// Stores prices as "amount of quote per 1 unit of base" with 18 decimal precision.
contract MockPriceOracle is IPriceOracle {
    string public constant name = "MockPriceOracle";
    address public admin;

    // prices[base][quote] = price of 1 unit of base in quote token units (scaled to 18 decimals)
    mapping(address => mapping(address => uint256)) public prices;

    error OnlyAdmin();
    error PriceNotSet();

    constructor() {
        admin = msg.sender;
    }

    /// @notice Set the price for a base/quote pair.
    /// @param base The base token address.
    /// @param quote The quote token address.
    /// @param price Price of 1 unit of base (10^baseDecimals) expressed in quote token smallest units (10^quoteDecimals),
    ///   scaled by 1e18. Example: NVDA (18 dec) priced at $135 in USDC (6 dec) = 135 * 1e6 * 1e18 / 1e18 = 135e6
    ///   In other words: price = (quoteAmount * 1e18) / baseAmount, where amounts are in their native decimals.
    function setPrice(address base, address quote, uint256 price) external {
        if (msg.sender != admin) revert OnlyAdmin();
        prices[base][quote] = price;
    }

    /// @inheritdoc IPriceOracle
    function getQuote(uint256 inAmount, address base, address quote) external view returns (uint256 outAmount) {
        if (base == quote) return inAmount;
        uint256 price = prices[base][quote];
        if (price == 0) revert PriceNotSet();
        outAmount = (inAmount * price) / 1e18;
    }

    /// @inheritdoc IPriceOracle
    function getQuotes(uint256 inAmount, address base, address quote)
        external
        view
        returns (uint256 bidOutAmount, uint256 askOutAmount)
    {
        if (base == quote) return (inAmount, inAmount);
        uint256 price = prices[base][quote];
        if (price == 0) revert PriceNotSet();
        uint256 outAmount = (inAmount * price) / 1e18;
        // No spread for demo — bid == ask
        bidOutAmount = outAmount;
        askOutAmount = outAmount;
    }
}
