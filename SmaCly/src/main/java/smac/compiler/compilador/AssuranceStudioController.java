package smac.compiler.compilador;

import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** JSON boundary for the Spring Assurance Studio; source edits stay in Blockly. */
@RestController
public final class AssuranceStudioController {
    private final AssuranceStudioService assurance;

    public AssuranceStudioController(AssuranceStudioService assurance) {
        this.assurance = assurance;
    }

    public record Request(String source) {}

    @PostMapping("/api/assurance/analyze")
    public ResponseEntity<?> analyze(@RequestBody Request request) {
        try {
            return ResponseEntity.ok(assurance.analyze(request == null ? null : request.source()));
        } catch (IllegalArgumentException invalid) {
            return ResponseEntity.badRequest().body(Map.of("error", invalid.getMessage()));
        } catch (AssuranceStudioService.AnalysisException failure) {
            return ResponseEntity.status(HttpStatus.UNPROCESSABLE_CONTENT)
                    .body(Map.of("error", failure.getMessage()));
        }
    }
}
