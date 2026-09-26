package media.collector.config;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

/**
 * Proves at startup that the application is really talking to the native
 * PostgreSQL instance, rather than to an in-memory stand-in:
 *
 * <pre>
 * [DATABASE] PostgreSQL connection established
 * [DATABASE] Host: localhost
 * [DATABASE] Port: 5432
 * [DATABASE] Database: media_collector
 * </pre>
 *
 * <p>A real round trip is made ({@code SELECT 1}) instead of trusting the
 * configuration, because HikariCP connects lazily: without this, a wrong port
 * or wrong database would only surface on the first user request.
 *
 * <p>On failure the diagnostic is written to the log and the application still
 * starts, so the API answers with a clean error rather than the whole process
 * disappearing.
 *
 * <p>Note that a completely unreachable database is usually reported even
 * earlier, by Hibernate, while it is resolving the JDBC dialect during
 * {@code ddl-auto}. That message is equally clear — {@code "Connection to
 * <host>:<port> refused. Check that the hostname and port are correct…"} — and
 * this runner simply never runs in that case. It matters for the failures
 * Hibernate cannot see: a server that accepts connections at boot but is gone
 * by the time this runs, or a DDL strategy that does not need a live
 * connection.
 *
 * <p><strong>Nothing secret is logged.</strong> Only host, port and database
 * name are read from the JDBC URL. The username, the password and the rest of
 * the connection string are never touched, and the {@link Throwable} is logged
 * only as its type and message - a JDBC failure message can otherwise embed
 * the connection properties.
 *
 * <p>Ordered before {@link DevelopmentDataSeeder} ({@code @Order(0)} vs
 * {@code @Order(10)}) so the seeder only ever runs against a connection that
 * was just proven to work.
 */
@Component
@Order(0)
public class DatabaseStartupLogger implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger("DATABASE");

    /**
     * Extracts host, port and database name from a PostgreSQL JDBC URL.
     * Everything after the database name (query parameters such as
     * {@code ?sslmode=require}) is ignored so a credential-bearing parameter
     * can never reach the log.
     */
    private static final Pattern JDBC_URL = Pattern.compile(
            "^jdbc:postgresql://([^/:?]+)(?::(\\d+))?/([^?]+)");

    private final DataSource dataSource;

    private final Environment environment;

    public DatabaseStartupLogger(DataSource dataSource, Environment environment) {
        this.dataSource = dataSource;
        this.environment = environment;
    }

    @Override
    public void run(ApplicationArguments args) {
        String url = jdbcUrl();
        if (url == null) {
            log.warn("[DATABASE] No PostgreSQL JDBC URL configured; using the default DataSource");
            return;
        }

        Matcher matcher = JDBC_URL.matcher(url);
        if (!matcher.matches()) {
            // Not the PostgreSQL driver - say so rather than printing a guess.
            log.warn("[DATABASE] Datasource is not PostgreSQL; skipping connectivity check");
            return;
        }

        String host = matcher.group(1);
        String port = matcher.group(2) == null ? "5432" : matcher.group(2);
        String database = matcher.group(3);

        try (Connection connection = dataSource.getConnection();
                Statement statement = connection.createStatement();
                ResultSet result = statement.executeQuery("SELECT 1")) {
            if (!result.next()) {
                throw new IllegalStateException("SELECT 1 returned no row");
            }
            log.info("[DATABASE] PostgreSQL connection established");
            log.info("[DATABASE] Host: {}", host);
            log.info("[DATABASE] Port: {}", port);
            log.info("[DATABASE] Database: {}", database);
        } catch (Exception ex) {
            log.error("[DATABASE] PostgreSQL connection failed ({})", ex.getClass().getSimpleName());
            log.error("[DATABASE] Target: {}:{}/{}", host, port, database);
            log.error("[DATABASE] Verify PostgreSQL service, database name, port and datasource configuration");
            log.debug("[DATABASE] Connection failure detail", ex);
        }
    }

    /**
     * Reads the effective JDBC URL from Spring's {@link Environment} so the
     * {@code ${DB_URL:...}} placeholder is already resolved, and only the URL
     * itself is read - never the username or the password.
     */
    private String jdbcUrl() {
        String configured = environment.getProperty("spring.datasource.url");
        if (configured == null || configured.isBlank()) {
            configured = "jdbc:postgresql://localhost:5432/media_collector";
        }
        return configured;
    }
}
