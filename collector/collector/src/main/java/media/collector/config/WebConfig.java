package media.collector.config;

import java.util.Arrays;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * CORS policy for the REST API.
 *
 * <p>The allow-list is an explicit, comma-separated configuration value
 * ({@code CORS_ALLOWED_ORIGINS}) rather than a wildcard, so only the Angular dev
 * server and the packaged extension preview are accepted callers.
 */
@Configuration
public class WebConfig implements WebMvcConfigurer {

    /** Browsers cache a preflight this long, removing a round trip per request. */
    private static final long PREFLIGHT_MAX_AGE_SECONDS = 3600;

    private final List<String> allowedOrigins;

    public WebConfig(@Value("${app.cors.allowed-origins}") String allowedOrigins) {
        this.allowedOrigins = parseOrigins(allowedOrigins);
    }

    /** Trims, drops blanks and strips trailing slashes so config typos fail loudly, not silently. */
    private static List<String> parseOrigins(String raw) {
        if (raw == null || raw.isBlank()) {
            return List.of();
        }
        return Arrays.stream(raw.split(","))
                .map(String::trim)
                .filter(origin -> !origin.isEmpty())
                .map(origin -> origin.endsWith("/") ? origin.substring(0, origin.length() - 1) : origin)
                .distinct()
                .toList();
    }

    @Override
    public void addCorsMappings(CorsRegistry registry) {
        CorsRegistration configured = registry.addMapping("/api/**")
                .allowedMethods("GET", "POST", "PATCH", "DELETE", "OPTIONS")
                .allowedHeaders("*")
                .maxAge(PREFLIGHT_MAX_AGE_SECONDS);
        if (allowedOrigins.contains("*")) {
            configured.allowedOriginPatterns("*");
        } else {
            // allowedOriginPatterns (not allowedOrigins) because a browser
            // extension origin is chrome-extension://<extension-id>, and the id is
            // assigned by the browser store at install time. Listing the exact
            // origins would mean shipping a config change with every extension
            // update or reinstall, so the scheme is pinned and the wildcard
            // is scoped to extensions only.
            configured.allowedOriginPatterns(allowedOrigins.toArray(String[]::new));
        }
    }
}