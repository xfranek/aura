// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title MockChainlinkFeed
/// @notice Mock Chainlink AggregatorV3Interface with admin-settable price.
/// Allows live price updates during demo.
contract MockChainlinkFeed {
    string public description;
    uint8 public immutable decimals;
    address public admin;

    int256 private _answer;
    uint256 private _updatedAt;
    uint80 private _roundId;

    error OnlyAdmin();

    constructor(string memory _description, uint8 _decimals, int256 initialAnswer) {
        description = _description;
        decimals = _decimals;
        admin = msg.sender;
        _answer = initialAnswer;
        _updatedAt = block.timestamp;
        _roundId = 1;
    }

    /// @notice Update the price (admin only). Called by backend or for demo drama.
    function setAnswer(int256 answer) external {
        if (msg.sender != admin) revert OnlyAdmin();
        _answer = answer;
        _updatedAt = block.timestamp;
        _roundId++;
    }

    /// @notice Chainlink AggregatorV3Interface
    function latestRoundData()
        external
        view
        returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)
    {
        return (_roundId, _answer, _updatedAt, _updatedAt, _roundId);
    }
}
