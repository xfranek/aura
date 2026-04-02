// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Script.sol";
import "forge-std/console.sol";

import {MockERC20} from "../src/MockERC20.sol";
import {MockChainlinkFeed} from "../src/MockChainlinkFeed.sol";
import {GenericFactory} from "euler-vault-kit/GenericFactory/GenericFactory.sol";
import {EulerRouter} from "euler-price-oracle/EulerRouter.sol";
import {ChainlinkOracle} from "euler-price-oracle/adapter/chainlink/ChainlinkOracle.sol";
import {IEVault} from "euler-vault-kit/EVault/IEVault.sol";

contract DeployBrkBx is Script {
    uint16 constant BORROW_LTV = 6500;
    uint16 constant LIQUIDATION_LTV = 7200;
    int256 constant INITIAL_PRICE = 52000000000; // $520, 8 decimals

    function run() external {
        uint256 deployerKey = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(deployerKey);

        address factoryAddr = vm.envAddress("FACTORY");
        address routerAddr = vm.envAddress("ORACLE");
        address usdcToken = vm.envAddress("USDC_TOKEN");
        address usdcVault = vm.envAddress("USDC_VAULT");

        vm.startBroadcast(deployerKey);

        MockERC20 brkbx = new MockERC20("Berkshire Hathaway xStock", "BRK.Bx", 18);
        MockChainlinkFeed feed = new MockChainlinkFeed("BRK.Bx / USD", 8, INITIAL_PRICE);

        address adapter = address(
            new ChainlinkOracle(address(brkbx), usdcToken, address(feed), 72 hours)
        );

        address vault = GenericFactory(factoryAddr).createProxy(
            address(0),
            false,
            abi.encodePacked(address(brkbx), routerAddr, usdcToken)
        );

        EulerRouter(routerAddr).govSetResolvedVault(vault, true);
        EulerRouter(routerAddr).govSetConfig(address(brkbx), usdcToken, adapter);

        IEVault(usdcVault).setLTV(vault, BORROW_LTV, LIQUIDATION_LTV, 0);
        IEVault(vault).setHookConfig(address(0), 0);
        IEVault(vault).setInterestRateModel(address(0));
        IEVault(vault).setInterestFee(0);

        vm.stopBroadcast();

        console.log("deployer", deployer);
        console.log("token", address(brkbx));
        console.log("vault", vault);
        console.log("feed", address(feed));
        console.log("adapter", adapter);
        console.log("price", uint256(INITIAL_PRICE));
        console.log("ltv", uint256(BORROW_LTV));
        console.log("liquidationLtv", uint256(LIQUIDATION_LTV));
    }
}
