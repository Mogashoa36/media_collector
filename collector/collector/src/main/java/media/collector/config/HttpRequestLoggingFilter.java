package media.collector.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Prints one readable trace line per API request so the round trip is visible
 * in the Spring Boot terminal:
 *
 * <pre>
 * [HTTP] POST /api/videos
 * [HTTP] Response 201 CREATED
 * [HTTP] Duration: 42 ms
 * </pre>
 *
 * <p>Deliberate omissions, because this runs on every request:
 * <ul>
 *   <li>No query string. The path alone identifies the operation, and query
 *       strings are the most likely place for a token to leak into a log.</li>
 *   <li>No headers and no body. In particular {@code Authorization},
 *       {@code Cookie} and any request payload are never read, so a credential
 *       cannot reach the log even indirectly.</li>
 *   <li>Only {@code /api/**} is traced. The Angular dev server serves the
 *       VideoVault assets, so everything else reaching this port is noise.</li>
 * </ul>
 *
 * <p>Runs at the highest precedence so the timing wraps the rest of the
 * filter chain, the security headers filter and the controller.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class HttpRequestLoggingFilter extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger("HTTP");

    private static final String API_PREFIX = "/api/";

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !request.getRequestURI().startsWith(API_PREFIX);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
            FilterChain filterChain) throws ServletException, IOException {
        long startedAt = System.nanoTime();
        String method = request.getMethod();
        String path = request.getRequestURI();

        // The Origin header is the single most useful fact when a browser call
        // is rejected by CORS, and it identifies the caller, not a credential.
        String origin = request.getHeader("Origin");
        if (origin != null && !origin.isBlank()) {
            log.info("[HTTP] {} {} (origin: {})", method, path, origin);
        } else {
            log.info("[HTTP] {} {}", method, path);
        }

        try {
            filterChain.doFilter(request, response);
        } finally {
            // `finally`, not the happy path: a request that blew up still has a
            // status and a duration worth seeing, and the response status is
            // whatever the exception handler settled on (500 when unhandled).
            int status = response.getStatus();
            log.info("[HTTP] Response {} {}", status, reasonPhrase(status));
            log.info("[HTTP] Duration: {} ms", elapsedMillis(startedAt));
        }
    }

    private static long elapsedMillis(long startedAtNanos) {
        return TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedAtNanos);
    }

    /** Falls back to the raw status when Tomcat reports a code Spring does not model. */
    private static String reasonPhrase(int status) {
        HttpStatus resolved = HttpStatus.resolve(status);
        return resolved == null ? "UNKNOWN" : resolved.getReasonPhrase();
    }
}
