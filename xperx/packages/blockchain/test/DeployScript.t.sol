// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import {DeployScript} from "../script/Deploy.s.sol";
import {XPerxFixture} from "./utils/XPerxFixture.t.sol";

contract DeployScriptTest is XPerxFixture {
    function test_run_deploys_and_writes_env_file() public {
        string memory envPath = string.concat(vm.projectRoot(), "/.env.deploy");

        uint256 deployerPrivateKey = 0xA11CE;
        vm.setEnv("PRIVATE_KEY", vm.toString(deployerPrivateKey));
        vm.setEnv("EAS_ADDRESS", vm.toString(address(eas)));
        vm.setEnv("SCHEMA_REGISTRY_ADDRESS", vm.toString(address(schemaRegistry)));

        DeployScript script = new DeployScript();
        script.run();

        string memory output = vm.readFile(envPath);

        assertTrue(_contains(output, "MOCK_TOKEN_ADDRESS="), "missing mock token address");
        assertTrue(_contains(output, "RESOLVER_ADDRESS="), "missing resolver address");
        assertTrue(_contains(output, "SCHEMA_UID="), "missing schema uid");
        assertTrue(_contains(output, "VERIFIER_ADDRESS="), "missing verifier address");
        assertFalse(_contains(output, "DOES_NOT_EXIST="), "unexpected fixture helper false path");
    }
}
