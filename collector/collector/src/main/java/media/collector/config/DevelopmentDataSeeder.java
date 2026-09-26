package media.collector.config;

import java.util.List;
import media.collector.exception.DuplicateVideoException;
import media.collector.video.dto.CreateVideoRequest;
import media.collector.video.dto.VideoResponse;
import media.collector.video.repository.VideoRepository;
import media.collector.video.service.VideoService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Profile;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

/**
 * Inserts two sample rows into the existing {@code videos} table so a fresh
 * checkout proves immediately that Spring Boot is really persisting to the
 * native PostgreSQL instance - not to an in-memory stand-in - and so the
 * VideoVault library has something to render on first load.
 *
 * <pre>
 * [DATABASE] Existing Video records: 0
 * [DATABASE] Creating development seed records
 * [DATABASE] Seed record created - ID: 3f2a...
 * [DATABASE] Seed record created - ID: 91b7...
 * [DATABASE] Development seed initialization completed
 * </pre>
 *
 * <p>Three properties keep this safe:
 * <ul>
 *   <li><strong>Development only.</strong> Bound to the {@code dev} profile,
 *       which is not active in a real deployment, so sample rows can never
 *       appear in production. {@code app.seed.enabled=false} suppresses them
 *       even in development.</li>
 *   <li><strong>Idempotent.</strong> Keyed on the seed URL - the same key
 *       {@code VideoService.create} already uses for duplicate detection - so
 *       restarting never inserts a second copy. A partially completed previous
 *       run repairs itself: only the missing rows are created.</li>
 *   <li><strong>No new persistence model.</strong> Records are written through
 *       the existing {@link VideoService}, so they obey the same validation
 *       and duplicate rules as a save from the browser, into the same
 *       {@code videos} table. No second entity, repository or table is
 *       involved.</li>
 * </ul>
 *
 * <p>Identifiers are not assumed: nothing here depends on a particular value
 * being generated, and the log reports whatever the database actually assigned.
 */
@Component
@Profile("dev")
@ConditionalOnProperty(name = "app.seed.enabled", havingValue = "true", matchIfMissing = true)
@Order(10)
public class DevelopmentDataSeeder implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger("DATABASE");

    /**
     * Reserved for documentation and never dereferenced ({@code example.com} is
     * IANA-reserved and cannot be registered), so a seed row can never point
     * at real media. The {@code dev.} host makes the records obvious in the
     * library at a glance.
     */
    private static final List<SeedRecord> SEEDS = List.of(
            new SeedRecord(
                    "Media Collector Development Seed 1",
                    "https://dev.example.com/media-collector/development-seed-1.mp4",
                    "Development"),
            new SeedRecord(
                    "Media Collector Development Seed 2",
                    "https://dev.example.com/media-collector/development-seed-2.mp4",
                    "Development"));

    private final VideoRepository videos;

    private final VideoService videoService;

    public DevelopmentDataSeeder(VideoRepository videos, VideoService videoService) {
        this.videos = videos;
        this.videoService = videoService;
    }

    @Override
    public void run(ApplicationArguments args) {
        long existing = videos.count();
        log.info("[DATABASE] Existing Video records: {}", existing);

        if (allSeedsPresent()) {
            log.info("[DATABASE] Development seed records already present");
            log.info("[DATABASE] No duplicate seed records created");
            return;
        }

        log.info("[DATABASE] Creating development seed records");
        int created = 0;
        for (SeedRecord seed : SEEDS) {
            if (createIfAbsent(seed)) {
                created++;
            }
        }
        log.info("[DATABASE] Development seed initialization completed - created: {} of {}", created, SEEDS.size());
    }

    /**
     * @return true when every seed URL is already stored
     */
    private boolean allSeedsPresent() {
        return SEEDS.stream().allMatch(seed -> videos.findFirstByUrl(seed.url()).isPresent());
    }

    private boolean createIfAbsent(SeedRecord seed) {
        if (videos.findFirstByUrl(seed.url()).isPresent()) {
            // One present and one missing (a previous run failed midway).
            log.info("[DATABASE] Seed record already present, skipping - {}", seed.title());
            return false;
        }
        try {
            // Through the service, not the repository: the seed must obey the
            // same rules as a browser save rather than bypass them.
            VideoResponse created = videoService.create(
                    new CreateVideoRequest(seed.title(), seed.url(), null, seed.platform(), List.of()));
            log.info("[DATABASE] Seed record created - ID: {}", created.id());
            return true;
        } catch (DuplicateVideoException duplicate) {
            // Lost a race with another instance starting at the same time.
            log.info("[DATABASE] Seed record already present, skipping - {}", seed.title());
            return false;
        }
    }

    /** One development row, expressed only in fields the entity already has. */
    private record SeedRecord(String title, String url, String platform) {
    }
}
