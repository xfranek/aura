// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "forge-std/Script.sol";
import {IEAS} from "@ethereum-attestation-service/eas-contracts/contracts/IEAS.sol";
import {ISchemaRegistry} from "@ethereum-attestation-service/eas-contracts/contracts/ISchemaRegistry.sol";
import {ISchemaResolver} from "@ethereum-attestation-service/eas-contracts/contracts/resolver/ISchemaResolver.sol";
import {MockXStock} from "../src/mocks/MockXStock.sol";
import {XPerxResolver} from "../src/XPerxResolver.sol";
import {XPerxVerifier} from "../src/XPerxVerifier.sol";

contract DeployScript is Script {
    function run() external {
        uint256 deployerPrivateKey = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(deployerPrivateKey);

        IEAS eas = IEAS(vm.envAddress("EAS_ADDRESS"));
        ISchemaRegistry registry = ISchemaRegistry(vm.envAddress("SCHEMA_REGISTRY_ADDRESS"));

        vm.startBroadcast(deployerPrivateKey);

        // 1. Deploy MockXStock (TSLAx)
        MockXStock token = new MockXStock("Tesla xStock", "TSLAx", 18);

        // 2. Deploy XPerxResolver
        XPerxResolver resolver = new XPerxResolver(eas, deployer, deployer);

        // 3. Register schema
        string memory schema = "address token, uint256 minBalance, uint256 perkId, address wallet, uint256 minHoldDays";
        bytes32 schemaUID = registry.register(schema, ISchemaResolver(address(resolver)), true);

        // 4. Deploy XPerxVerifier
        XPerxVerifier verifier = new XPerxVerifier(eas, schemaUID, address(resolver));

        // 5. Add MockXStock as supported token
        resolver.addSupportedToken(address(token));

        // 6. Mint 1000 TSLAx to deployer
        token.mint(deployer, 1000 ether);

        vm.stopBroadcast();

        // Write deployed addresses to .env.deploy
        string memory output = string.concat(
            "MOCK_TOKEN_ADDRESS=",
            vm.toString(address(token)),
            "\n",
            "RESOLVER_ADDRESS=",
            vm.toString(address(resolver)),
            "\n",
            "SCHEMA_UID=",
            vm.toString(schemaUID),
            "\n",
            "VERIFIER_ADDRESS=",
            vm.toString(address(verifier)),
            "\n"
        );
        vm.writeFile(".env.deploy", output);

        console.log("Deployed MockXStock:    ", address(token));
        console.log("Deployed XPerxResolver: ", address(resolver));
        console.log("Schema UID:             ");
        console.logBytes32(schemaUID);
        console.log("Deployed XPerxVerifier: ", address(verifier));
    }
}
