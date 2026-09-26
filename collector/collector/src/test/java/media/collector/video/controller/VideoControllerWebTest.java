package media.collector.video.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import media.collector.video.dto.CreateVideoRequest;
import media.collector.video.entity.Video;
import media.collector.video.repository.VideoRepository;
import media.collector.video.service.VideoService;
import org.hibernate.cfg.JdbcSettings;
import org.hibernate.resource.jdbc.spi.StatementInspector;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.hibernate.autoconfigure.HibernatePropertiesCustomizer;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

/**
 * End-to-end HTTP tests against the real repository, JPQL and exception handler
 * (H2 in PostgreSQL compatibility mode).
 *
 * <p>These lock in what a mocked unit test cannot prove: the JSON contract stays
 * byte-compatible with the pre-DTO API, validation failures return {@code 400}
 * instead of {@code 500}, and collection membership is fetched in a fixed number
 * of queries rather than one per row.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class VideoControllerWebTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private VideoService videoService;

    @Autowired
    private VideoRepository videos;

    @Autowired
    private SqlCounter sqlCounter;

    @BeforeEach
    void reset() {
        videos.deleteAll();
    }

    @Test
    void createThenReadRoundTripsTheDocumentedJsonShape() throws Exception {
        String body = objectMapper.writeValueAsString(new CreateVideoRequest(
                "Spring Boot Microservices Tutorial", "https://example.com/video",
                "https://example.com/image.jpg", "YouTube", List.of("Java", "Tutorials")));

        String created = mockMvc.perform(post("/api/videos").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").isNotEmpty())
                .andExpect(jsonPath("$.title").value("Spring Boot Microservices Tutorial"))
                .andExpect(jsonPath("$.url").value("https://example.com/video"))
                .andExpect(jsonPath("$.thumbnail").value("https://example.com/image.jpg"))
                .andExpect(jsonPath("$.platform").value("YouTube"))
                .andExpect(jsonPath("$.savedAt").isNotEmpty())
                .andExpect(jsonPath("$.favorite").value(false))
                .andExpect(jsonPath("$.collections", org.hamcrest.Matchers.contains("Java", "Tutorials")))
                .andReturn().getResponse().getContentAsString();

        String id = objectMapper.readTree(created).get("id").asText();
        mockMvc.perform(get("/api/videos/{id}", id))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("Spring Boot Microservices Tutorial"));
    }

    @Test
    void blankRequiredFieldsAreRejectedWithFieldViolations() throws Exception {
        mockMvc.perform(post("/api/videos").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"  \",\"url\":\"\",\"platform\":\"\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400))
                .andExpect(jsonPath("$.path").value("/api/videos"))
                .andExpect(jsonPath("$.message").value("Validation failed"))
                .andExpect(jsonPath("$.violations.length()").value(3));
    }

    @Test
    void oversizedTitleIsRejectedBeforeReachingTheDatabase() throws Exception {
        String body = objectMapper.writeValueAsString(
                new CreateVideoRequest("x".repeat(501), "https://example.com", null, "YouTube", null));

        mockMvc.perform(post("/api/videos").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.violations[0].field").value("title"));
    }

    @Test
    void malformedJsonIsRejectedWithoutLeakingInternals() throws Exception {
        mockMvc.perform(post("/api/videos").contentType(MediaType.APPLICATION_JSON).content("{ not json"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("Malformed JSON request body"))
                .andExpect(jsonPath("$.timestamp").isNotEmpty());
    }

    @Test
    void unknownVideoReturnsCleanNotFoundBody() throws Exception {
        mockMvc.perform(get("/api/videos/{id}", "does-not-exist"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.status").value(404))
                .andExpect(jsonPath("$.message").value("Video not found: does-not-exist"));
    }

    @Test
    void wrongHttpMethodKeepsItsOwnStatusCode() throws Exception {
        mockMvc.perform(put("/api/videos/x").contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isMethodNotAllowed());
    }

    @Test
    void patchAppliesOnlyProvidedFields() throws Exception {
        String id = create("Original", "https://example.com/original", "Original Platform");

        mockMvc.perform(patch("/api/videos/{id}", id).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Updated\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("Updated"))
                .andExpect(jsonPath("$.url").value("https://example.com/original"))
                .andExpect(jsonPath("$.platform").value("Original Platform"));
    }

    @Test
    void favoriteEndpointTogglesAndDeleteThenReadIsNotFound() throws Exception {
        String id = create("Toggle me", "https://example.com/toggle", "YouTube");

        mockMvc.perform(patch("/api/videos/{id}/favorite", id))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.favorite").value(true));

        mockMvc.perform(delete("/api/videos/{id}", id)).andExpect(status().isNoContent());
        mockMvc.perform(get("/api/videos/{id}", id)).andExpect(status().isNotFound());
    }

    @Test
    void paginatedSearchFiltersAndPagesResults() throws Exception {
        create("LoFi hip hop beats", "https://example.com/1", "YouTube");
        create("Sourdough bread guide", "https://example.com/2", "Vimeo");
        create("LoFi jazz session", "https://example.com/3", "Vimeo");

        mockMvc.perform(get("/api/videos/search").queryParam("query", "lofi").param("size", "10"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content.length()").value(2))
                .andExpect(jsonPath("$.totalElements").value(2))
                .andExpect(jsonPath("$.first").value(true))
                .andExpect(jsonPath("$.last").value(true));

        mockMvc.perform(get("/api/videos/search").queryParam("platform", "Vimeo"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(2));

        mockMvc.perform(get("/api/videos/search").param("size", "1").param("sort", "title"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content.length()").value(1))
                .andExpect(jsonPath("$.totalPages").value(3))
                .andExpect(jsonPath("$.last").value(false));
    }

    @Test
    void searchCanFilterByCollection() throws Exception {
        // Only the first video is filed, otherwise the filter cannot narrow anything.
        String id = create("In a folder", "https://example.com/folder", "YouTube", List.of("Java"));
        create("Not in a folder", "https://example.com/loose", "YouTube", List.of());
        assertThat(id).isNotBlank();

        mockMvc.perform(get("/api/videos/search").queryParam("collection", "Java"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].title").value("In a folder"));
    }

    /**
     * Saving the same URL twice is a conflict, not a second row.
     *
     * <p>The extension used to prevent this with a local-storage check, which
     * only works while that one browser profile is online and current. The check
     * now lives in the service so every client is covered.
     */
    @Test
    void savingTheSameUrlTwiceAnswers409() throws Exception {
        String body = objectMapper.writeValueAsString(
                new CreateVideoRequest("LoFi session", "https://example.com/lofi", null, "YouTube", null));

        mockMvc.perform(post("/api/videos").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated());

        mockMvc.perform(post("/api/videos").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.status").value(409))
                .andExpect(jsonPath("$.message").value(
                        org.hamcrest.Matchers.containsString("already saved")));

        // The original is untouched - a rejected duplicate must not overwrite it.
        mockMvc.perform(get("/api/videos"))
                .andExpect(jsonPath("$.length()").value(1));
    }

    /** Updating the stored record is the way to resolve a duplicate, not a second insert. */
    @Test
    void updatingTheDuplicateKeepsASingleRecord() throws Exception {
        String body = objectMapper.writeValueAsString(
                new CreateVideoRequest("Original title", "https://example.com/dup", null, "YouTube", null));
        String created = mockMvc.perform(post("/api/videos").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String id = objectMapper.readTree(created).get("id").asString();

        mockMvc.perform(patch("/api/videos/{id}", id).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Updated title\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("Updated title"));

        mockMvc.perform(get("/api/videos"))
                .andExpect(jsonPath("$.length()").value(1));
    }
    /**
     * A {@code %} typed into the search box must be searched for literally.
     *
     * <p>{@code likePattern} used to interpolate the raw term into
     * {@code '%' + term + '%'}, so {@code %} degraded into "match anything" and a
     * {@code _} into a single-character wildcard. Both silently widened the result
     * set instead of narrowing it.
     */
    @Test
    void searchTreatsWildcardCharactersLiterally() throws Exception {
        create("100% cotton guide", "https://example.com/cotton", "YouTube");
        create("LoFi beats", "https://example.com/lofi", "Vimeo");

        // "%" must not act as a wildcard: only the title that really contains it.
        mockMvc.perform(get("/api/videos/search").queryParam("query", "%"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].title").value("100% cotton guide"));

        // "_" must not match an arbitrary character, so it matches nothing here.
        mockMvc.perform(get("/api/videos/search").queryParam("query", "L_Fi"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(0));

        // A title that literally contains the underscore is still found.
        create("snake_case naming", "https://example.com/snake", "Vimeo");
        mockMvc.perform(get("/api/videos/search").queryParam("query", "snake_case"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1));
    }

    /**
     * Regression guard for the N+1 problem: {@code Video.collections} used to be
     * {@code EAGER}, so loading the gallery issued one extra SELECT per row.
     * With the {@code @EntityGraph} the statement count must stay constant.
     */
    @Test
    @Transactional
    void loadsCollectionsWithoutNPlusOne() {
        for (int i = 0; i < 10; i++) {
            videoService.create(new CreateVideoRequest("Video " + i, "https://example.com/" + i,
                    null, "YouTube", List.of("Java", "Tutorials")));
        }
        videos.flush();

        // Count only the read under test; the seeding above is deliberately excluded.
        sqlCounter.reset();
        List<Video> loaded = videos.findAllByOrderBySavedAtDesc();
        int statements = sqlCounter.count();

        assertThat(loaded).hasSize(10);
        assertThat(loaded.get(0).getCollections()).containsExactlyInAnyOrder("Java", "Tutorials");
        // The lower bound proves the inspector is actually wired into Hibernate -
        // without it the counter would read 0 and this guard would pass vacuously.
        // One statement for the videos plus one for the joined collection table;
        // fetching membership per row instead would push this to eleven.
        assertThat(statements).as("collection membership must not be fetched per row")
                .isBetween(1, 2);
    }

    /**
     * Page counts for a fixed page size of 6.
     *
     * <p>Pinned because paging is the one place where an off-by-one is invisible in
     * the UI: the gallery just shows one fewer row. 6 fills exactly one page, 7
     * spills into a second, 12 fills two, and 13 needs a third.
     */
    @Test
    void pageCountFollowsThePageSize() throws Exception {
        assertEquals(1, totalPagesFor(6));
        assertEquals(2, totalPagesFor(7));
        assertEquals(2, totalPagesFor(12));
        assertEquals(3, totalPagesFor(13));
    }

    /** Seeds {@code count} videos and returns the total page count reported for size 6. */
    private int totalPagesFor(int count) throws Exception {
        videos.deleteAll();
        for (int i = 0; i < count; i++) {
            create("Paged " + i, "https://example.com/paged/" + i, "YouTube");
        }
        String body = mockMvc.perform(get("/api/videos/search")
                        .queryParam("size", "6")
                        .queryParam("page", "0"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(body).get("totalPages").asInt();
    }

    /**
     * The page size clamp must hold on the search endpoint too, not just the list:
     * a client asking for the whole table in one page is refused the same way.
     */
    @Test
    void clampsAnOversizedPageSize() throws Exception {
        create("Only one", "https://example.com/one", "YouTube");

        mockMvc.perform(get("/api/videos/search").queryParam("size", "5000"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.size").value(200));
    }

    /** Creates a video filed in the default "Java" collection, for tests that ignore membership. */
    private String create(String title, String url, String platform) throws Exception {
        return create(title, url, platform, List.of("Java"));
    }

    private String create(String title, String url, String platform, List<String> collections) throws Exception {
        String created = mockMvc.perform(post("/api/videos").contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                new CreateVideoRequest(title, url, null, platform, collections))))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(created).get("id").asString();
    }

    /**
     * Counts the SQL statements Hibernate sends to the database.
     *
     * <p>{@code Statistics} cannot answer "how many statements did that one call
     * issue" in Hibernate 7 - the prepared-statement counter is dominated by
     * statement caching and the execution counter is gone - so the count comes from
     * a {@link StatementInspector}, the single point every statement passes through
     * on its way to JDBC.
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

        /** Installs the counter so Hibernate reports every statement through it. */
        @Bean
        HibernatePropertiesCustomizer statementCountingCustomizer(SqlCounter sqlCounter) {
            return properties -> properties.put(JdbcSettings.STATEMENT_INSPECTOR, sqlCounter);
        }
    }
}