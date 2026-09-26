package media.collector.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Adds conservative response headers to every API response.
 *
 * <p>Without them a JSON response can be MIME-sniffed into something executable,
 * leaks the full media URL as a {@code Referer} to any third-party host the
 * client talks to next, and may be cached by intermediaries even though the
 * payload is a private media library.
 *
 * <p>Deliberately minimal: no CSP or HSTS, because this API only ever serves
 * JSON and adding framing policies here would not harden it.
 */
@Component
public class SecurityHeadersFilter extends OncePerRequestFilter {

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
            FilterChain filterChain) throws ServletException, IOException {
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("Referrer-Policy", "no-referrer");
        response.setHeader("Cache-Control", "no-store");
        filterChain.doFilter(request, response);
    }
}