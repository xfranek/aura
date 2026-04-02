// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";

import {MockERC20} from "../src/MockERC20.sol";
import {MockChainlinkFeed} from "../src/MockChainlinkFeed.sol";

import {EthereumVaultConnector} from "ethereum-vault-connector/EthereumVaultConnector.sol";
import {GenericFactory} from "euler-vault-kit/GenericFactory/GenericFactory.sol";
import {ProtocolConfig} from "euler-vault-kit/ProtocolConfig/ProtocolConfig.sol";
import {SequenceRegistry} from "euler-vault-kit/SequenceRegistry/SequenceRegistry.sol";
import {EVault} from "euler-vault-kit/EVault/EVault.sol";
import {Base} from "euler-vault-kit/EVault/shared/Base.sol";
import {Dispatch} from "euler-vault-kit/EVault/Dispatch.sol";
import {IEVault, IBorrowing} from "euler-vault-kit/EVault/IEVault.sol";
import {IRMLinearKink} from "euler-vault-kit/InterestRateModels/IRMLinearKink.sol";
import {EulerRouter} from "euler-price-oracle/EulerRouter.sol";
import {ChainlinkOracle} from "euler-price-oracle/adapter/chainlink/ChainlinkOracle.sol";

import {Initialize} from "euler-vault-kit/EVault/modules/Initialize.sol";
import {Token} from "euler-vault-kit/EVault/modules/Token.sol";
import {Vault} from "euler-vault-kit/EVault/modules/Vault.sol";
import {Borrowing} from "euler-vault-kit/EVault/modules/Borrowing.sol";
import {Liquidation} from "euler-vault-kit/EVault/modules/Liquidation.sol";
import {RiskManager} from "euler-vault-kit/EVault/modules/RiskManager.sol";
import {BalanceForwarder} from "euler-vault-kit/EVault/modules/BalanceForwarder.sol";
import {Governance} from "euler-vault-kit/EVault/modules/Governance.sol";

contract DemoFlowTest is Test {
    uint256 constant RATE_4_PCT_APY = 1243000000000000000;

    address admin = address(this);
    address demoUser;

    MockERC20 usdc;
    MockERC20[7] stockTokens;
    MockChainlinkFeed[7] feeds;
    string[7] symbols = ["NVDA", "AAPL", "TSLA", "AMZN", "KO", "NFLX", "SPOT"];
    int256[7] chainlinkPrices = [int256(13500000000), 19500000000, 25500000000, 18700000000, 6200000000, 68000000000, 32000000000];
    uint16[7] borrowLTVs = [uint16(7500), 8000, 6000, 7500, 7000, 6500, 5500];
    uint16[7] liquidationLTVs = [uint16(8000), 8500, 7000, 8000, 7500, 7200, 6500];
    uint256[7] demoAmounts = [100 ether, 50 ether, 8 ether, 20 ether, 30 ether, 3 ether, 2 ether];

    EthereumVaultConnector evc;
    EulerRouter router;
    IRMLinearKink irm;
    address usdcVault;
    address[7] stockVaults;

    function setUp() public {
        demoUser = vm.addr(0xdead);

        usdc = new MockERC20("Mock USDC", "USDC", 6);
        for (uint256 i = 0; i < 7; i++) {
            stockTokens[i] = new MockERC20(string.concat("Mock ", symbols[i]), symbols[i], 18);
        }

        evc = new EthereumVaultConnector();
        SequenceRegistry seqRegistry = new SequenceRegistry();
        ProtocolConfig protocolConfig = new ProtocolConfig(admin, admin);
        protocolConfig.setInterestFeeRange(0, 1e4);

        router = new EulerRouter(address(evc), admin);
        irm = new IRMLinearKink(RATE_4_PCT_APY, 0, 0, uint32(type(uint32).max));

        // Chainlink feeds + adapters
        for (uint256 i = 0; i < 7; i++) {
            feeds[i] = new MockChainlinkFeed(
                string.concat(symbols[i], " / USD"), 8, chainlinkPrices[i]
            );
            // Deploy Euler's real ChainlinkOracle adapter
            address adapter = address(new ChainlinkOracle(
                address(stockTokens[i]), address(usdc), address(feeds[i]), 1 hours
            ));
            router.govSetConfig(address(stockTokens[i]), address(usdc), adapter);
        }

        // Deploy EVault stack
        Base.Integrations memory integrations = Base.Integrations({
            evc: address(evc),
            protocolConfig: address(protocolConfig),
            sequenceRegistry: address(seqRegistry),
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
        GenericFactory factory = new GenericFactory(admin);
        factory.setImplementation(address(evaultImpl));

        // Create vaults
        usdcVault = factory.createProxy(
            address(0), false, abi.encodePacked(address(usdc), address(router), address(usdc))
        );
        for (uint256 i = 0; i < 7; i++) {
            stockVaults[i] = factory.createProxy(
                address(0), false, abi.encodePacked(address(stockTokens[i]), address(router), address(usdc))
            );
            router.govSetResolvedVault(stockVaults[i], true);
        }

        // Configure USDC vault — 4% APY
        IEVault(usdcVault).setHookConfig(address(0), 0);
        IEVault(usdcVault).setInterestRateModel(address(irm));
        IEVault(usdcVault).setMaxLiquidationDiscount(2000);
        IEVault(usdcVault).setInterestFee(1000);
        for (uint256 i = 0; i < 7; i++) {
            IEVault(usdcVault).setLTV(stockVaults[i], borrowLTVs[i], liquidationLTVs[i], 0);
        }

        for (uint256 i = 0; i < 7; i++) {
            IEVault(stockVaults[i]).setHookConfig(address(0), 0);
            IEVault(stockVaults[i]).setInterestRateModel(address(0));
            IEVault(stockVaults[i]).setInterestFee(0);
        }

        // Seed USDC vault
        usdc.mint(admin, 10_000_000e6);
        usdc.approve(usdcVault, 10_000_000e6);
        IEVault(usdcVault).deposit(10_000_000e6, admin);

        // Setup demo user
        for (uint256 i = 0; i < 7; i++) {
            stockTokens[i].mint(demoUser, demoAmounts[i]);
        }
        vm.startPrank(demoUser);
        for (uint256 i = 0; i < 7; i++) {
            stockTokens[i].approve(stockVaults[i], demoAmounts[i]);
            IEVault(stockVaults[i]).deposit(demoAmounts[i], demoUser);
        }
        for (uint256 i = 0; i < 7; i++) {
            evc.enableCollateral(demoUser, stockVaults[i]);
        }
        evc.enableController(demoUser, usdcVault);
        vm.stopPrank();
    }

    function test_01_StartingPortfolio() public view {
        assertEq(IEVault(stockVaults[2]).balanceOf(demoUser), 8 ether, "TSLA = 8");
        assertEq(IEVault(usdcVault).debtOf(demoUser), 0, "Zero debt");

        (uint256 collateral, uint256 liability) = IEVault(usdcVault).accountLiquidity(demoUser, false);
        assertGt(collateral, 0, "Has collateral");
        assertEq(liability, 0, "Zero liability");
        console.log("Borrow capacity:", collateral);
    }

    function test_02_AmazonPurchase() public {
        vm.prank(demoUser);
        evc.call(usdcVault, demoUser, 0, abi.encodeCall(IBorrowing.borrow, (50e6, admin)));

        // Cashback: 0.01 AMZN
        stockTokens[3].mint(demoUser, 0.01 ether);
        vm.startPrank(demoUser);
        stockTokens[3].approve(stockVaults[3], 0.01 ether);
        IEVault(stockVaults[3]).deposit(0.01 ether, demoUser);
        vm.stopPrank();

        assertGt(IEVault(stockVaults[3]).balanceOf(demoUser), 20 ether, "AMZN increased");
        assertEq(IEVault(usdcVault).debtOf(demoUser), 50e6, "$50 debt");
    }

    function test_03_TeslaPerkUnlock() public {
        vm.prank(demoUser);
        evc.call(usdcVault, demoUser, 0, abi.encodeCall(IBorrowing.borrow, (200e6, admin)));

        stockTokens[2].mint(demoUser, 3 ether);
        vm.startPrank(demoUser);
        stockTokens[2].approve(stockVaults[2], 3 ether);
        IEVault(stockVaults[2]).deposit(3 ether, demoUser);
        vm.stopPrank();

        assertEq(IEVault(stockVaults[2]).balanceOf(demoUser), 11 ether, "TSLA = 11");
        console.log("TESLA FSD - UNLOCKED");

        (uint256 col, uint256 lia) = IEVault(usdcVault).accountLiquidity(demoUser, false);
        assertGt(col, lia, "Healthy");
    }

    function test_04_FullDemoFlow() public {
        // Amazon purchase
        vm.prank(demoUser);
        evc.call(usdcVault, demoUser, 0, abi.encodeCall(IBorrowing.borrow, (50e6, admin)));
        stockTokens[3].mint(demoUser, 0.01 ether);
        vm.startPrank(demoUser);
        stockTokens[3].approve(stockVaults[3], 0.01 ether);
        IEVault(stockVaults[3]).deposit(0.01 ether, demoUser);
        vm.stopPrank();

        // Tesla purchase
        vm.prank(demoUser);
        evc.call(usdcVault, demoUser, 0, abi.encodeCall(IBorrowing.borrow, (200e6, admin)));
        stockTokens[2].mint(demoUser, 3 ether);
        vm.startPrank(demoUser);
        stockTokens[2].approve(stockVaults[2], 3 ether);
        IEVault(stockVaults[2]).deposit(3 ether, demoUser);
        vm.stopPrank();

        console.log("=== FINAL STATE ===");
        console.log("Debt:", IEVault(usdcVault).debtOf(demoUser) / 1e6, "USDC");
        console.log("TSLA:", IEVault(stockVaults[2]).balanceOf(demoUser) / 1e18);
        console.log("Interest rate:", IEVault(usdcVault).interestRate());

        (uint256 col, uint256 lia) = IEVault(usdcVault).accountLiquidity(demoUser, false);
        console.log("Collateral:", col, "Liability:", lia);

        assertEq(IEVault(usdcVault).debtOf(demoUser), 250e6);
        assertEq(IEVault(stockVaults[2]).balanceOf(demoUser), 11 ether);
        assertGt(col, lia);
    }

    function test_05_ChainlinkPriceUpdate() public {
        // Simulate NVDA earnings beat: $135 -> $200
        (uint256 colBefore,) = IEVault(usdcVault).accountLiquidity(demoUser, false);

        feeds[0].setAnswer(20000000000); // $200.00 in 8 decimals

        (uint256 colAfter,) = IEVault(usdcVault).accountLiquidity(demoUser, false);
        assertGt(colAfter, colBefore, "Collateral should increase after price bump");
        console.log("NVDA price bump $135 -> $200");
        console.log("Collateral before:", colBefore, "after:", colAfter);
        console.log("Capacity increase:", colAfter - colBefore);
    }

    function test_06_InterestAccrual() public {
        // Borrow some USDC
        vm.prank(demoUser);
        evc.call(usdcVault, demoUser, 0, abi.encodeCall(IBorrowing.borrow, (1000e6, admin)));

        uint256 debtBefore = IEVault(usdcVault).debtOf(demoUser);

        // Fast-forward 1 year
        vm.warp(block.timestamp + 365.2425 days);

        uint256 debtAfter = IEVault(usdcVault).debtOf(demoUser);
        uint256 interestAccrued = debtAfter - debtBefore;

        console.log("Borrowed: $1000 USDC");
        console.log("After 1 year:", debtAfter / 1e6, "USDC");
        console.log("Interest accrued:", interestAccrued / 1e6, "USDC");

        // Should be roughly $40 (4% of $1000)
        assertGt(interestAccrued, 38e6, "At least ~$38 interest");
        assertLt(interestAccrued, 42e6, "At most ~$42 interest");
    }
}
