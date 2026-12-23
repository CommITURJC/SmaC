package smac.compiler.compilador;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.concurrent.TimeUnit;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Runs the same bundled Assurance Core used by Eclipse on generated Solidity. */
@Service
public final class AssuranceStudioService {
    private static final int MAX_SOURCE_CHARS = 1_000_000;
    private static final long MAX_ARCHIVE_BYTES = 8_000_000;
    private static final long MAX_EXPANDED_BYTES = 32_000_000;
    private static final long MAX_REPORT_BYTES = 20_000_000;
    private static final String RUNTIME_SHA256 = "7126909ee94df00bd85a602d594de2246176218e35343b777285756ad462c392";
    private final JsonMapper mapper = JsonMapper.builder().build();
    private final String node;
    private final String solc;

    public AssuranceStudioService(@Value("${smac.assurance.node:node}") String node,
            @Value("${compilador.solc.ruta:solc}") String solc) {
        this.node = node;
        this.solc = solc;
    }

    public JsonNode analyze(String source) {
        if (source == null || source.isBlank() || source.length() > MAX_SOURCE_CHARS)
            throw new IllegalArgumentException("El contrato debe contener entre 1 y 1.000.000 caracteres.");
        Path request = null;
        Process process = null;
        try {
            request = Files.createTempDirectory("smacly-assurance-");
            Path runtime = request.resolve("runtime");
            unpackRuntime(runtime);
            Path contract = request.resolve("Contract.sol");
            Files.writeString(contract, source, StandardCharsets.UTF_8, StandardOpenOption.CREATE_NEW);
            Path output = request.resolve("report.json");
            Path errors = request.resolve("engine.log");
            process = new ProcessBuilder(node, runtime.resolve("cli_assurance.mjs").toString(),
                    "--project", contract.toString(), "--host", "smacly", "--solc",
                    "--solc-path", solc, "--semantic-graph")
                    .directory(request.toFile()).redirectOutput(output.toFile()).redirectError(errors.toFile()).start();
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(65);
            while (!process.waitFor(250, TimeUnit.MILLISECONDS)) {
                if (Files.size(output) > MAX_REPORT_BYTES || Files.size(errors) > 1_000_000) {
                    stopProcessTree(process);
                    throw new AnalysisException("La salida de Assurance supera el límite permitido.");
                }
                if (System.nanoTime() >= deadline) {
                    stopProcessTree(process);
                    throw new AnalysisException("Assurance excedió el tiempo de análisis.");
                }
            }
            if (process.exitValue() != 0) {
                String detail = Files.size(errors) > 4_000 ? "" : Files.readString(errors, StandardCharsets.UTF_8).trim();
                throw new AnalysisException(detail.isEmpty() ? "Assurance no pudo analizar el contrato." : detail);
            }
            if (!Files.isRegularFile(output) || Files.size(output) > MAX_REPORT_BYTES)
                throw new AnalysisException("El informe de Assurance supera el límite permitido.");
            return mapper.readTree(Files.readString(output, StandardCharsets.UTF_8));
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new AnalysisException("El análisis fue interrumpido.", interrupted);
        } catch (IOException failure) {
            throw new AnalysisException("No se pudo ejecutar Assurance. Comprueba los runtimes Node y solc del servidor.", failure);
        } finally {
            if (process != null && process.isAlive()) stopProcessTree(process);
            if (request != null) removeTemporaryDirectory(request);
        }
    }

    private static void stopProcessTree(Process process) {
        process.descendants().forEach(ProcessHandle::destroyForcibly);
        process.destroyForcibly();
    }

    private void unpackRuntime(Path root) throws IOException {
        Files.createDirectory(root);
        try (InputStream resource = getClass().getResourceAsStream("/assurance/assurance-core-runtime.zip")) {
            if (resource == null) throw new IOException("Falta el motor Assurance empaquetado");
            byte[] archive = resource.readNBytes((int) MAX_ARCHIVE_BYTES + 1);
            if (archive.length > MAX_ARCHIVE_BYTES) throw new IOException("Archivo Assurance demasiado grande");
            try {
                String actual = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(archive));
                if (!RUNTIME_SHA256.equals(actual)) throw new IOException("El motor Assurance no coincide con su versión verificada");
            } catch (NoSuchAlgorithmException impossible) {
                throw new IllegalStateException("Java no proporciona SHA-256", impossible);
            }
            long expanded = 0;
            int entries = 0;
            try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(archive))) {
                ZipEntry entry;
                while ((entry = zip.getNextEntry()) != null) {
                    if (++entries > 500) throw new IOException("Demasiados archivos en Assurance");
                    Path target = root.resolve(entry.getName()).normalize();
                    if (!target.startsWith(root) || target.equals(root)) throw new IOException("Ruta inválida en Assurance");
                    if (entry.isDirectory()) Files.createDirectories(target);
                    else {
                        Files.createDirectories(target.getParent());
                        try (OutputStream out = Files.newOutputStream(target, StandardOpenOption.CREATE_NEW)) {
                            byte[] buffer = new byte[8192];
                            int count;
                            while ((count = zip.read(buffer)) != -1) {
                                expanded += count;
                                if (expanded > MAX_EXPANDED_BYTES) throw new IOException("Motor Assurance demasiado grande");
                                out.write(buffer, 0, count);
                            }
                        }
                    }
                    zip.closeEntry();
                }
            }
            if (!Files.isRegularFile(root.resolve("cli_assurance.mjs")) || entries < 100)
                throw new IOException("El motor Assurance está incompleto");
        }
    }

    private static void removeTemporaryDirectory(Path root) {
        try (var files = Files.walk(root)) {
            for (Path file : files.sorted(Comparator.reverseOrder()).toList()) Files.deleteIfExists(file);
        } catch (IOException ignored) {
            // A failed cleanup must not replace the analysis result.
        }
    }

    public static final class AnalysisException extends RuntimeException {
        public AnalysisException(String message) { super(message); }
        public AnalysisException(String message, Throwable cause) { super(message, cause); }
    }
}
