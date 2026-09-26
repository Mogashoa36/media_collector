package media.collector.config;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;
import org.springframework.test.context.ActiveProfiles;

/**
 * The other half of the seed guarantee: sample rows must not exist outside the
 * {@code dev} profile, so a real deployment can never be handed two fake
 * videos.
 *
 * <p>Only the {@code test} profile is active - the same situation a production
 * run is in, where {@code SPRING_PROFILES_ACTIVE} is something other than
 * {@code dev}.
 *
 * <p>The guarantee is asserted structurally: the seeder is simply not a bean
 * outside {@code dev}, so it cannot run. A row count would be the wrong check -
 * the test datasource is a single named in-memory H2 shared by every context in
 * the JVM ({@code DB_CLOSE_DELAY=-1}), so leftover rows from the seeder's own
 * test would make the count depend on execution order rather than on behaviour.
 */
@SpringBootTest
@ActiveProfiles("test")
class NoSeedOutsideDevProfileTest {

    @Autowired
    private ApplicationContext context;

    @Test
    void theSeederIsNotRegisteredWithoutTheDevProfile() {
        assertThat(context.getBeanNamesForType(DevelopmentDataSeeder.class)).isEmpty();
    }
}
