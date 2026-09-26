package media.collector.exception;

/**
 * Thrown when a requested resource does not exist.
 *
 * <p>Replaces the {@code ResponseStatusException} that controllers used to build
 * inline, so the HTTP mapping lives in one place
 * ({@link ApiExceptionHandler}) instead of being spread across controllers.
 */
public class ResourceNotFoundException extends RuntimeException {

    public ResourceNotFoundException(String message) {
        super(message);
    }

    public static ResourceNotFoundException video(String id) {
        return new ResourceNotFoundException("Video not found: " + id);
    }

    public static ResourceNotFoundException collection(String name) {
        return new ResourceNotFoundException("Collection not found: " + name);
    }
}
