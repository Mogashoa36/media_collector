package media.collector.collection.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import media.collector.collection.dto.CollectionSummaryResponse;
import media.collector.collection.entity.Collection;
import media.collector.collection.repository.CollectionRepository;
import media.collector.collection.service.CollectionService;
import media.collector.video.entity.Video;
import media.collector.video.repository.VideoRepository;
import org.hibernate.cfg.JdbcSettings;
import org.hibernate.resource.jdbc.spi.StatementInspector;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.hibernate.autoconfigure.HibernatePropertiesCustomizer;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

/**
 * The collections view payload: member counts and preview tiles.
 *
 * <p>Saved timestamps are set explicitly rather than left to
 * {@code Instant.now()}, because "the two most recently saved" is the whole point
 * of the preview and two rows created in the same millisecond would make the
 * ordering untestable.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class CollectionSummaryWebTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private CollectionRepository collections;

    @Autowired
    private VideoRepository videos;

    @Autowired
    private CollectionService collectionService;

    @Autowired
    private SqlCounter sqlCounter;

    @BeforeEach
    void reset() {
        videos.deleteAll();
        collections.deleteAll();
    }

    private void member(String collectionName, String videoId, String thumbnail, Instant savedAt) {
        videos.save(new Video(videoId, "Video " + videoId, "https://example.com/" + videoId,
                thumbnail, "YouTube", savedAt, false, List.of(collectionName)));
    }

    @Test
    @DisplayName("a preview shows the two most recently saved videos, newest first")
    void previewUsesTheTwoMostRecentMembers() throws Exception {
        member("Funny Cats", "old", "old.jpg", Instant.parse("2026-01-01T00:00:00Z"));
        member("Funny Cats", "newest", "newest.jpg", Instant.parse("2026-03-01T00:00:00Z"));
        member("Funny Cats", "middle", "middle.jpg", Instant.parse("2026-02-01T00:00:00Z"));

        mockMvc.perform(get("/api/collections/summary"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", org.hamcrest.Matchers.hasSize(1)))
                .andExpect(jsonPath("$[0].name").value("Funny Cats"))
                .andExpect(jsonPath("$[0].videoCount").value(3))
                .andExpect(jsonPath("$[0].previews", org.hamcrest.Matchers.hasSize(2)))
                .andExpect(jsonPath("$[0].previews[0].thumbnail").value("newest.jpg"))
                .andExpect(jsonPath("$[0].previews[1].thumbnail").value("middle.jpg"));
    }

    @Test
    @DisplayName("a collection with one video shows one thumbnail, not two")
    void singleMemberCollectionShowsOneThumbnail() throws Exception {
        member("Solo", "only", "only.jpg", Instant.parse("2026-01-01T00:00:00Z"));

        mockMvc.perform(get("/api/collections/summary"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].previews", org.hamcrest.Matchers.hasSize(1)))
                .andExpect(jsonPath("$[0].previews[0].thumbnail").value("only.jpg"))
                .andExpect(jsonPath("$[0].videoCount").value(1));
    }

    @Test
    @DisplayName("an empty collection still appears, so it does not look lost")
    void emptyCollectionStillAppears() throws Exception {
        collections.save(new Collection("Tutorials"));

        mockMvc.perform(get("/api/collections/summary"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", org.hamcrest.Matchers.hasSize(1)))
                .andExpect(jsonPath("$[0].name").value("Tutorials"))
                .andExpect(jsonPath("$[0].videoCount").value(0))
                .andExpect(jsonPath("$[0].previews", org.hamcrest.Matchers.hasSize(0)));
    }
    @Test
    void countsEveryMemberNotJustThePreviewedOnes() {
        for (int i = 0; i < 5; i++) {
            member("Big", "v" + i, "t" + i + ".jpg", Instant.parse("2026-01-0" + (i + 1) + "T00:00:00Z"));
        }

        List<CollectionSummaryResponse> summaries = collectionService.findSummaries();

        assertThat(summaries).hasSize(1);
        assertThat(summaries.get(0).videoCount()).isEqualTo(5);
        assertThat(summaries.get(0).previews()).hasSize(2);
    }

    /**
     * N+1 guard: assembling the whole view must not cost a query per collection.
     *
     * <p>Five collections built one preview at a time would issue five lookups. The
     * membership scan plus the collection list is a fixed two, so the count must
     * not grow with the number of collections.
     */
    @Test
    @Transactional
    void summaryDoesNotScaleQueriesWithCollectionCount() {
        for (int c = 0; c < 5; c++) {
            String name = "Collection " + c;
            collections.save(new Collection(name));
            member(name, name + "-a", "a.jpg", Instant.parse("2026-01-02T00:00:00Z"));
            member(name, name + "-b", "b.jpg", Instant.parse("2026-01-01T00:00:00Z"));
        }
        videos.flush();

        sqlCounter.reset();
        List<CollectionSummaryResponse> summaries = collectionService.findSummaries();
        int statements = sqlCounter.count();

        assertThat(summaries).hasSize(5);
        // The lower bound proves the inspector really is wired in; without it the
        // counter would read 0 and this guard would pass without testing anything.
        assertThat(statements).as("previews must not be fetched per collection").isBetween(2, 3);
    }

    /**
     * Counts the SQL statements Hibernate sends to the database.
     *
     * <p>{@code Statistics} cannot answer "how many statements did that one call
     * issue" in Hibernate 7, so the count comes from a {@link StatementInspector} -
     * the single point every statement passes through on its way to JDBC. Same
     * approach as {@code VideoControllerWebTest}, restated here so this test does
     * not depend on a nested class in another test.
     */
    static final class SqlCounter implements StatementInspector {

        private static final long serialVersionUID = 1L;

        private final AtomicInteger statements = new AtomicInteger();

        @Override
        public String inspect(String sql) {
            statements.incrementAndGet();
            return sql;
        }

        void reset() {
            statements.set(0);
        }

        int count() {
            return statements.get();
        }
    }

    @TestConfiguration(proxyBeanMethods = false)
    static class StatementCountingConfiguration {

        @Bean
        SqlCounter sqlCounter() {
            return new SqlCounter();
        }

        @Bean
        HibernatePropertiesCustomizer statementCountingCustomizer(SqlCounter sqlCounter) {
            return properties -> properties.put(JdbcSettings.STATEMENT_INSPECTOR, sqlCounter);
        }
    }
}
