// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Script.sol";
import "forge-std/console.sol";

// Custom contracts
import {MockERC20} from "../src/MockERC20.sol";
import {MockChainlinkFeed} from "../src/MockChainlinkFeed.sol";

// Euler v2 — EVC
import {EthereumVaultConnector} from "ethereum-vault-connector/EthereumVaultConnector.sol";

// Euler v2 — Vault Kit
import {GenericFactory} from "euler-vault-kit/GenericFactory/GenericFactory.sol";
import {ProtocolConfig} from "euler-vault-kit/ProtocolConfig/ProtocolConfig.sol";
import {SequenceRegistry} from "euler-vault-kit/SequenceRegistry/SequenceRegistry.sol";
import {EVault} from "euler-vault-kit/EVault/EVault.sol";
import {Base} from "euler-vault-kit/EVault/shared/Base.sol";
import {Dispatch} from "euler-vault-kit/EVault/Dispatch.sol";
import {IRMLinearKink} from "euler-vault-kit/InterestRateModels/IRMLinearKink.sol";

// Euler Price Oracle — real Chainlink adapter
import {EulerRouter} from "euler-price-oracle/EulerRouter.sol";
import {ChainlinkOracle} from "euler-price-oracle/adapter/chainlink/ChainlinkOracle.sol";

// Deployable module contracts
import {Initialize} from "euler-vault-kit/EVault/modules/Initialize.sol";
import {Token} from "euler-vault-kit/EVault/modules/Token.sol";
import {Vault} from "euler-vault-kit/EVault/modules/Vault.sol";
import {Borrowing} from "euler-vault-kit/EVault/modules/Borrowing.sol";
import {Liquidation} from "euler-vault-kit/EVault/modules/Liquidation.sol";
import {RiskManager} from "euler-vault-kit/EVault/modules/RiskManager.sol";
import {BalanceForwarder} from "euler-vault-kit/EVault/modules/BalanceForwarder.sol";
import {Governance} from "euler-vault-kit/EVault/modules/Governance.sol";

// Euler v2 interfaces
import {IEVault, IBorrowing} from "euler-vault-kit/EVault/IEVault.sol";

contract Deploy is Script {
    // 4% APY as per-second rate in 1e27 scale
    // (1.04)^(1/31556952) - 1 ≈ 1.243e-9 → 1.243e18 in 1e27 scale
    uint256 constant RATE_4_PCT_APY = 1243000000000000000;

    struct TokenConfig {
        string name;
        string symbol;
        uint8 decimals;
        int256 chainlinkPrice; // 8 decimals (Chainlink standard)
        uint16 borrowLTV;
        uint16 liquidationLTV;
        uint256 demoAmount;
    }

    function run() external {
        uint256 deployerKey = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(deployerKey);
        address demoUser = vm.envOr("DEMO_USER", deployer);

        console.log("Deployer:", deployer);
        console.log("Demo user:", demoUser);

        vm.startBroadcast(deployerKey);

        // ════════════════════════════════════════════════════
        // 1. Deploy mock tokens
        // ════════════════════════════════════════════════════
        MockERC20 usdc = new MockERC20("Mock USDC", "USDC", 6);
        console.log("USDC token:", address(usdc));

        // Chainlink prices in 8 decimals: $135.00 = 13500000000
        TokenConfig[7] memory stocks = [
            TokenConfig("Mock NVIDIA",    "NVDA", 18, 13500000000, 7500, 8000, 100 ether),
            TokenConfig("Mock Apple",     "AAPL", 18, 19500000000, 8000, 8500, 50 ether),
            TokenConfig("Mock Tesla",     "TSLA", 18, 25500000000, 6000, 7000, 8 ether),
            TokenConfig("Mock Amazon",    "AMZN", 18, 18700000000, 7500, 8000, 20 ether),
            TokenConfig("Mock Coca-Cola", "KO",   18,  6200000000, 7000, 7500, 30 ether),
            TokenConfig("Mock Netflix",   "NFLX", 18, 68000000000, 6500, 7200, 3 ether),
            TokenConfig("Mock Spotify",   "SPOT", 18, 32000000000, 5500, 6500, 2 ether)
        ];

        MockERC20[7] memory stockTokens;
        for (uint256 i = 0; i < 7; i++) {
            stockTokens[i] = new MockERC20(stocks[i].name, stocks[i].symbol, stocks[i].decimals);
            console.log(stocks[i].symbol, "token:", address(stockTokens[i]));
        }

        // ════════════════════════════════════════════════════
        // 2. Deploy Euler v2 infrastructure
        // ════════════════════════════════════════════════════
        EthereumVaultConnector evc = new EthereumVaultConnector();
        console.log("EVC:", address(evc));

        SequenceRegistry sequenceRegistry = new SequenceRegistry();
        ProtocolConfig protocolConfig = new ProtocolConfig(deployer, deployer);
        protocolConfig.setInterestFeeRange(0, 1e4);

        // Oracle: EulerRouter -> ChainlinkOracle adapters -> MockChainlinkFeeds
        EulerRouter router = new EulerRouter(address(evc), deployer);
        console.log("EulerRouter:", address(router));

        // IRM: flat 4% APY (baseRate=4%, slopes=0, kink irrelevant)
        IRMLinearKink irm = new IRMLinearKink(RATE_4_PCT_APY, 0, 0, uint32(type(uint32).max));
        console.log("IRM (4% APY):", address(irm));

        // ════════════════════════════════════════════════════
        // 3. Deploy Chainlink oracle stack
        // ════════════════════════════════════════════════════
        // One MockChainlinkFeed per stock (AggregatorV3Interface, 8 decimals)
        // One ChainlinkOracle adapter per stock (Euler's real adapter)
        MockChainlinkFeed[7] memory feeds;
        address[7] memory chainlinkAdapters;

        for (uint256 i = 0; i < 7; i++) {
            // Deploy mock Chainlink feed
            feeds[i] = new MockChainlinkFeed(
                string.concat(stocks[i].symbol, " / USD"),
                8, // standard Chainlink decimals
                stocks[i].chainlinkPrice
            );
            console.log(stocks[i].symbol, "feed:", address(feeds[i]));

            // Deploy Euler's real ChainlinkOracle adapter pointing to our mock feed
            chainlinkAdapters[i] = address(new ChainlinkOracle(
                address(stockTokens[i]),  // base
                address(usdc),            // quote
                address(feeds[i]),        // Chainlink feed
                365 days                  // maxStaleness (demo — feeds updated manually)
            ));
        }

        // ════════════════════════════════════════════════════
        // 4. Deploy EVault modules + implementation
        // ════════════════════════════════════════════════════
        Base.Integrations memory integrations = Base.Integrations({
            evc: address(evc),
            protocolConfig: address(protocolConfig),
            sequenceRegistry: address(sequenceRegistry),
            balanceTracker: address(0),
            permit2: address(0)
        });

        Dispatch.DeployedModules memory modules = Dispatch.DeployedModules({
            initialize: address(new Initialize(integrations)),
            token: address(new Token(integrations)),
            vault: address(new Vault(integrations)),
            borrowing: address(new Borrowing(integrations)),
            liquidation: address(new Liquidation(integrations)),
            riskManager: address(new RiskManager(integrations)),
            balanceForwarder: address(new BalanceForwarder(integrations)),
            governance: address(new Governance(integrations))
        });

        EVault evaultImpl = new EVault(integrations, modules);
        GenericFactory factory = new GenericFactory(deployer);
        factory.setImplementation(address(evaultImpl));
        console.log("Factory:", address(factory));

        // ════════════════════════════════════════════════════
        // 5. Create vaults
        // ════════════════════════════════════════════════════
        address usdcVault = factory.createProxy(
            address(0), false, abi.encodePacked(address(usdc), address(router), address(usdc))
        );
        console.log("USDC vault:", usdcVault);

        address[7] memory stockVaults;
        for (uint256 i = 0; i < 7; i++) {
            stockVaults[i] = factory.createProxy(
                address(0), false, abi.encodePacked(address(stockTokens[i]), address(router), address(usdc))
            );
            console.log(stocks[i].symbol, "vault:", stockVaults[i]);
        }

        // ════════════════════════════════════════════════════
        // 6. Configure EulerRouter
        // ════════════════════════════════════════════════════
        // Resolve vault shares -> underlying via convertToAssets
        for (uint256 i = 0; i < 7; i++) {
            router.govSetResolvedVault(stockVaults[i], true);
        }
        // Route each stock_token/USDC pair to its ChainlinkOracle adapter
        for (uint256 i = 0; i < 7; i++) {
            router.govSetConfig(address(stockTokens[i]), address(usdc), chainlinkAdapters[i]);
        }

        // ════════════════════════════════════════════════════
        // 7. Configure vaults
        // ════════════════════════════════════════════════════
        IEVault usdcV = IEVault(usdcVault);
        usdcV.setHookConfig(address(0), 0);
        usdcV.setInterestRateModel(address(irm));  // 4% APY
        usdcV.setMaxLiquidationDiscount(2000);
        usdcV.setInterestFee(1000); // 10% of interest goes to protocol

        for (uint256 i = 0; i < 7; i++) {
            usdcV.setLTV(stockVaults[i], stocks[i].borrowLTV, stocks[i].liquidationLTV, 0);
        }

        for (uint256 i = 0; i < 7; i++) {
            IEVault(stockVaults[i]).setHookConfig(address(0), 0);
            IEVault(stockVaults[i]).setInterestRateModel(address(0));
            IEVault(stockVaults[i]).setInterestFee(0);
        }

        // ════════════════════════════════════════════════════
        // 8. Seed USDC vault with liquidity
        // ════════════════════════════════════════════════════
        uint256 usdcLiquidity = 10_000_000e6;
        usdc.mint(deployer, usdcLiquidity);
        usdc.approve(usdcVault, usdcLiquidity);
        IEVault(usdcVault).deposit(usdcLiquidity, deployer);
        console.log("USDC vault seeded with 10M USDC");

        // ════════════════════════════════════════════════════
        // 9. Set up demo user
        // ════════════════════════════════════════════════════
        for (uint256 i = 0; i < 7; i++) {
            stockTokens[i].mint(demoUser, stocks[i].demoAmount);
        }

        if (demoUser == deployer) {
            _setupDemoUser(evc, stockTokens, stockVaults, stocks, usdcVault, demoUser);
        }

        vm.stopBroadcast();

        if (demoUser != deployer) {
            uint256 demoKey = vm.envUint("DEMO_USER_KEY");
            vm.startBroadcast(demoKey);
            _setupDemoUser(evc, stockTokens, stockVaults, stocks, usdcVault, demoUser);
            vm.stopBroadcast();
        }

        // ════════════════════════════════════════════════════
        // 10. Output
        // ════════════════════════════════════════════════════
        _writeDeploymentJson(
            evc, router, usdc, usdcVault, stockTokens, stockVaults, stocks, feeds, factory, irm, demoUser, deployer
        );
    }

    function _setupDemoUser(
        EthereumVaultConnector evc,
        MockERC20[7] memory stockTokens,
        address[7] memory stockVaults,
        TokenConfig[7] memory stocks,
        address usdcVault,
        address demoUser
    ) internal {
        for (uint256 i = 0; i < 7; i++) {
            stockTokens[i].approve(stockVaults[i], stocks[i].demoAmount);
            IEVault(stockVaults[i]).deposit(stocks[i].demoAmount, demoUser);
        }
        for (uint256 i = 0; i < 7; i++) {
            evc.enableCollateral(demoUser, stockVaults[i]);
        }
        evc.enableController(demoUser, usdcVault);
        console.log("Demo user fully configured");
    }

    function _writeDeploymentJson(
        EthereumVaultConnector evc,
        EulerRouter router,
        MockERC20 usdc,
        address usdcVault,
        MockERC20[7] memory stockTokens,
        address[7] memory stockVaults,
        TokenConfig[7] memory stocks,
        MockChainlinkFeed[7] memory feeds,
        GenericFactory factory,
        IRMLinearKink irm,
        address demoUser,
        address operator
    ) internal {
        string memory json = "{";
        json = string.concat(json, '"chain":"ink-testnet",');
        json = string.concat(json, '"chainId":"', vm.toString(block.chainid), '",');
        json = string.concat(
            json, '"rpc":"', vm.envOr("INK_RPC", string("https://rpc-gel-sepolia.inkonchain.com")), '",'
        );
        json = string.concat(json, '"explorer":"https://explorer-sepolia.inkonchain.com",');
        json = string.concat(json, '"evc":"', vm.toString(address(evc)), '",');
        json = string.concat(json, '"oracle":"', vm.toString(address(router)), '",');
        json = string.concat(json, '"irm":"', vm.toString(address(irm)), '",');
        json = string.concat(json, '"factory":"', vm.toString(address(factory)), '",');
        json = string.concat(json, '"usdcToken":"', vm.toString(address(usdc)), '",');
        json = string.concat(json, '"usdcVault":"', vm.toString(usdcVault), '",');
        json = string.concat(json, '"demoUser":"', vm.toString(demoUser), '",');
        json = string.concat(json, '"operator":"', vm.toString(operator), '",');

        json = string.concat(json, '"tokens":{');
        for (uint256 i = 0; i < 7; i++) {
            if (i > 0) json = string.concat(json, ",");
            json = string.concat(json, '"', stocks[i].symbol, '":{');
            json = string.concat(json, '"token":"', vm.toString(address(stockTokens[i])), '",');
            json = string.concat(json, '"vault":"', vm.toString(stockVaults[i]), '",');
            json = string.concat(json, '"feed":"', vm.toString(address(feeds[i])), '",');
            json = string.concat(json, '"price":', vm.toString(uint256(stocks[i].chainlinkPrice)), ",");
            json = string.concat(json, '"ltv":', vm.toString(uint256(stocks[i].borrowLTV)), ",");
            json = string.concat(json, '"liquidationLtv":', vm.toString(uint256(stocks[i].liquidationLTV)));
            json = string.concat(json, "}");
        }
        json = string.concat(json, "}}");

        vm.writeFile("deployments.json", json);
        console.log("deployments.json written");
    }
}
