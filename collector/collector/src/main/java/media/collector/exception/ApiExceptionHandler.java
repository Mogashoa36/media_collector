package media.collector.exception;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.ConstraintViolationException;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.HandlerMethodValidationException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.server.ResponseStatusException;

/**
 * Single place where application failures become HTTP responses.
 *
 * <p>Guarantees for API clients:
 * <ul>
 *   <li>every error is a {@link ErrorResponse} with a meaningful status code;</li>
 *   <li>no stack trace, SQL statement or exception class name ever reaches the
 *       client — unexpected failures are logged with full detail instead;</li>
 *   <li>Spring MVC's own status-carrying exceptions (unknown route, wrong
 *       method, unsupported media type…) keep their original status instead of
 *       being flattened into {@code 500}.</li>
 * </ul>
 */
@RestControllerAdvice
public class ApiExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);

    @ExceptionHandler(ResourceNotFoundException.class)
    public ResponseEntity<ErrorResponse> handleNotFound(ResourceNotFoundException ex,
            HttpServletRequest request) {
        return build(HttpStatus.NOT_FOUND, ex.getMessage(), request, List.of());
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ErrorResponse> handleBodyValidation(MethodArgumentNotValidException ex,
            HttpServletRequest request) {
        List<ErrorResponse.FieldViolation> violations = ex.getBindingResult().getFieldErrors().stream()
                .map(error -> new ErrorResponse.FieldViolation(error.getField(),
                        error.getDefaultMessage() == null ? "is invalid" : error.getDefaultMessage()))
                .toList();
        return build(HttpStatus.BAD_REQUEST, "Validation failed", request, violations);
    }

    @ExceptionHandler({HandlerMethodValidationException.class, ConstraintViolationException.class,
            MethodArgumentTypeMismatchException.class, MissingServletRequestParameterException.class,
            HttpMessageNotReadableException.class})
    public ResponseEntity<ErrorResponse> handleBadRequest(Exception ex, HttpServletRequest request) {
        return build(HttpStatus.BAD_REQUEST, describe(ex), request, List.of());
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<ErrorResponse> handleResponseStatus(ResponseStatusException ex,
            HttpServletRequest request) {
        HttpStatus status = HttpStatus.resolve(ex.getStatusCode().value());
        return build(status == null ? HttpStatus.INTERNAL_SERVER_ERROR : status,
                ex.getReason() == null ? ex.getMessage() : ex.getReason(), request, List.of());
    }

    /**
     * A save that would duplicate an existing record. The stored video is
     * returned alongside the message so a client can offer to update it rather
     * than making the user re-submit.
     */
    @ExceptionHandler(DuplicateVideoException.class)
    public ResponseEntity<ErrorResponse> handleDuplicate(DuplicateVideoException ex,
            HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(ErrorResponse.of(HttpStatus.CONFLICT.value(), "Conflict", ex.getMessage(),
                        request.getRequestURI()));
    }
    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<ErrorResponse> handleConflict(DataIntegrityViolationException ex,
            HttpServletRequest request) {
        log.warn("Data integrity violation on {}: {}", request.getRequestURI(), ex.getMessage());
        return build(HttpStatus.CONFLICT, "The request conflicts with the current state of the resource",
                request, List.of());
    }

    /**
     * Catch-all. Preserves the status of anything Spring already modelled as an
     * {@link org.springframework.web.ErrorResponse}; everything else becomes a logged
     * {@code 500} with a deliberately generic client message.
     */
    @ExceptionHandler(Exception.class)
    public ResponseEntity<ErrorResponse> handleUnexpected(Exception ex, HttpServletRequest request) {
        if (ex instanceof org.springframework.web.ErrorResponse errorResponse) {
            HttpStatus status = HttpStatus.resolve(errorResponse.getStatusCode().value());
            return build(status == null ? HttpStatus.BAD_REQUEST : status, errorResponse.getBody().getDetail(),
                    request, List.of());
        }
        log.error("Unhandled exception for {} {}", request.getMethod(), request.getRequestURI(), ex);
        return build(HttpStatus.INTERNAL_SERVER_ERROR, "An unexpected error occurred", request, List.of());
    }

    private static String describe(Exception ex) {
        if (ex instanceof HttpMessageNotReadableException) {
            return "Malformed JSON request body";
        }
        if (ex instanceof MethodArgumentTypeMismatchException mismatch) {
            return "Parameter '" + mismatch.getName() + "' has an invalid value";
        }
        if (ex instanceof MissingServletRequestParameterException missing) {
            return "Missing required parameter '" + missing.getParameterName() + "'";
        }
        return ex.getMessage() == null ? "Request validation failed" : ex.getMessage();
    }

    private static ResponseEntity<ErrorResponse> build(HttpStatus status, String message,
            HttpServletRequest request, List<ErrorResponse.FieldViolation> violations) {
        ErrorResponse body = ErrorResponse.of(status.value(), status.getReasonPhrase(),
                message == null ? status.getReasonPhrase() : message, request.getRequestURI(), violations);
        return ResponseEntity.status(status).body(body);
    }
}