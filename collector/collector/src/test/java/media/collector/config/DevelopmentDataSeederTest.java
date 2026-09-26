package media.collector.config;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import media.collector.video.dto.CreateVideoRequest;
import media.collector.video.entity.Video;
import media.collector.video.repository.VideoRepository;
import media.collector.video.service.VideoService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

/**
 * Pins the two guarantees the development seed data exists for: it really does
 * land in the database, and restarting never doubles it.
 *
 * <p>Both the {@code dev} and {@code test} profiles are active. {@code dev} is
 * what binds the seeder (production must not receive sample rows) and
 * {@code test} is what swaps the datasource for in-memory H2, so the assertions
 * run against a real repository and real SQL without needing PostgreSQL.
 * {@code test} is listed last so it wins when both supply a property.
 */
@SpringBootTest
@ActiveProfiles({ "dev", "test" })
class DevelopmentDataSeederTest {

    private static final List<String> SEED_TITLES = List.of(
            "Media Collector Development Seed 1",
            "Media Collector Development Seed 2");

    @Autowired
    private VideoRepository videos;

    @Autowired
    private VideoService videoService;

    @Autowired
    private DevelopmentDataSeeder seeder;

    /** The seeder ignores its arguments, so the runner can be invoked directly. */
    private static final ApplicationArguments NO_ARGS = null;

    @BeforeEach
    void emptyTheTable() {
        // The context start already ran the seeder once; every test starts from
        // a known-empty table so "first run" and "second run" are exact.
        videos.deleteAll();
    }

    @Test
    void createsExactlyTwoSeedRecordsOnFirstRun() {
        seeder.run(NO_ARGS);

        List<Video> stored = videos.findAll();
        assertThat(stored).hasSize(2);
        assertThat(stored).extracting(Video::getTitle)
                .containsExactlyInAnyOrderElementsOf(SEED_TITLES);
    }

    @Test
    void seedsUseOnlyFieldsTheEntityAlreadyHas() {
        seeder.run(NO_ARGS);

        List<Video> stored = videos.findAll();
        assertThat(stored).allSatisfy(video -> {
            assertThat(video.getId()).isNotBlank();
            assertThat(video.getUrl()).startsWith("https://");
            assertThat(video.getPlatform()).isNotBlank();
            assertThat(video.getSavedAt()).isNotNull();
        });
    }

    @Test
    void aSecondRunDoesNotCreateDuplicates() {
        seeder.run(NO_ARGS);
        List<String> firstRunIds = videos.findAll().stream().map(Video::getId).toList();

        seeder.run(NO_ARGS);
        seeder.run(NO_ARGS);

        assertThat(videos.count()).isEqualTo(2);
        assertThat(videos.findAll()).extracting(Video::getId)
                .containsExactlyInAnyOrderElementsOf(firstRunIds);
    }

    @Test
    void aPartiallySeededTableIsCompletedRatherThanReset() {
        // Simulates a run that died between the two inserts.
        videoService.create(new CreateVideoRequest(
                SEED_TITLES.get(0),
                "https://dev.example.com/media-collector/development-seed-1.mp4",
                null, "Development", List.of()));

        seeder.run(NO_ARGS);

        assertThat(videos.count()).isEqualTo(2);
        assertThat(videos.findAll()).extracting(Video::getTitle)
                .containsExactlyInAnyOrderElementsOf(SEED_TITLES);
    }

    @Test
    void seededRecordsAreOrdinaryVideosThatTheApiCanServe() {
        seeder.run(NO_ARGS);

        // The seed uses the same service the API uses, so a seeded row must be
        // indistinguishable from one pasted into the popup.
        assertThat(videoService.findAll()).hasSize(2);
        assertThat(videoService.findAll()).allSatisfy(response ->
                assertThat(response.id()).isNotBlank());
    }

    @Test
    void seedingLeavesUnrelatedExistingRecordsAlone() {
        // The library is not empty on a developer's machine. Seeding must add
        // to it, never clear it.
        videoService.create(new CreateVideoRequest(
                "A Video I Saved Myself", "https://example.com/mine", null, "Vimeo", List.of()));

        seeder.run(NO_ARGS);

        assertThat(videos.count()).isEqualTo(3);
        assertThat(videos.findAll()).extracting(Video::getUrl)
                .contains("https://example.com/mine");
    }
}
