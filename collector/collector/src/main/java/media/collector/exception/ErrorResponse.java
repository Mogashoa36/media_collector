package media.collector.exception;

import java.time.Instant;
import java.util.List;

/**
 * Uniform error body returned by {@link ApiExceptionHandler}.
 *
 * <p>Never contains a stack trace, SQL fragment or exception class name — those
 * are logged server-side instead.
 */
public record ErrorResponse(
        Instant timestamp,
        int status,
        String error,
        String message,
        String path,
        List<FieldViolation> violations) {

    public record FieldViolation(String field, String message) {
    }

    public static ErrorResponse of(int status, String error, String message, String path) {
        return new ErrorResponse(Instant.now(), status, error, message, path, List.of());
    }

    public static ErrorResponse of(int status, String error, String message, String path,
            List<FieldViolation> violations) {
        return new ErrorResponse(Instant.now(), status, error, message, path, violations);
    }
}