package smac.compiler.compilador;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

class AssuranceStudioServiceTest {
    @Test
    void rejectsBlankInputBeforeStartingProcesses() {
        var service = new AssuranceStudioService("node", "solc");
        assertThrows(IllegalArgumentException.class, () -> service.analyze("  "));
    }

    @Test
    void bundledEngineReportsLiteralLoopButNotLoopWithReturn() {
        String compiler = System.getenv("SMAC_TEST_SOLC");
        Assumptions.assumeTrue(compiler != null && Files.isRegularFile(Path.of(compiler)));
        var service = new AssuranceStudioService("node", compiler);
        JsonNode report = service.analyze("""
                // SPDX-License-Identifier: MIT
                pragma solidity ^0.8.20;
                contract LoopReview {
                    function stuck() external pure { while (true) { uint256 n = 1; n; } }
                    function exits() external pure returns (uint256) { while (true) { return 1; } }
                }
                """);
        int matches = 0;
        for (JsonNode finding : report.get("findings")) {
            if ("SMAC-AC-LITERAL-NONTERMINATING-LOOP-REVIEW".equals(finding.get("code").asString())) {
                matches++;
                assertEquals("verified", finding.get("evidence").get("status").asString());
            }
        }
        assertEquals(1, matches);
        assertTrue(report.get("repairPolicy").get("automaticSourceEdits").isBoolean());
    }
}
