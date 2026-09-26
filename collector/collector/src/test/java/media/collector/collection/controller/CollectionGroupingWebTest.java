package media.collector.collection.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Arrays;
import java.util.List;
import java.util.stream.Collectors;
import media.collector.collection.repository.CollectionRepository;
import media.collector.video.repository.VideoRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

/**
 * Automatic collection grouping, end to end over HTTP.
 *
 * <p>Deliberately not a mocked unit test: the decision depends on a real JPQL
 * prefix query, a case-insensitive collection lookup and the element collection
 * being written, and only this level proves the three compose. The matching rules
 * themselves are pinned in {@code TitleGroupingTest}.
 *
 * <p>Videos are cleared before each test as well as collections, because grouping
 * looks at what is already saved - leftover rows would silently group titles the
 * test expects to stand alone.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class CollectionGroupingWebTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private CollectionRepository collections;

    @Autowired
    private VideoRepository videos;

    @BeforeEach
    void reset() {
        // Videos first: their memberships are what the collections view reads.
        videos.deleteAll();
        collections.deleteAll();
    }

    private void createVideo(String title, String url, String... collectionNames) throws Exception {
        String names = Arrays.stream(collectionNames)
                .map(name -> '"' + name + '"')
                .collect(Collectors.joining(","));
        mockMvc.perform(post("/api/videos").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"" + title + "\",\"url\":\"" + url + "\","
                                + "\"platform\":\"YouTube\",\"collections\":[" + names + "]}"))
                .andExpect(status().isCreated());
    }

    private List<String> collectionsOf(String title) {
        // The @EntityGraph variant: plain findAll() would leave the lazily loaded
        // element collection uninitialised outside a transaction.
        return videos.findAllByOrderBySavedAtDesc().stream()
                .filter(video -> video.getTitle().equals(title))
                .findFirst()
                .orElseThrow(() -> new AssertionError("no video titled " + title))
                .getCollections();
    }

    @Test
    @DisplayName("the brief's example: the second Funny Cats video forms the collection")
    void groupsOnTheSecondMatchingVideo() throws Exception {
        createVideo("Funny Cats Playing Outside", "https://example.com/1");
        // Nothing to group with yet: one video must not invent a folder.
        assertThat(collections.findAll()).isEmpty();
        assertThat(collectionsOf("Funny Cats Playing Outside")).isEmpty();

        createVideo("Funny Cats Sleeping", "https://example.com/2");
        createVideo("Funny Cats Compilation", "https://example.com/3");

        assertThat(collections.findAll()).extracting("name").containsExactly("Funny Cats");
        // The video that started the group is retro-filed too, so the collection is
        // complete rather than missing its first member.
        assertThat(collectionsOf("Funny Cats Playing Outside")).containsExactly("Funny Cats");
        assertThat(collectionsOf("Funny Cats Sleeping")).containsExactly("Funny Cats");
        assertThat(collectionsOf("Funny Cats Compilation")).containsExactly("Funny Cats");
    }

    @Test
    @DisplayName("Amazing Cats and Amazing Dogs must not group on the shared word")
    void oneSharedWordIsNotEnough() throws Exception {
        createVideo("Amazing Cats", "https://example.com/1");
        createVideo("Amazing Dogs", "https://example.com/2");

        assertThat(collections.findAll()).isEmpty();
        assertThat(collectionsOf("Amazing Cats")).isEmpty();
        assertThat(collectionsOf("Amazing Dogs")).isEmpty();
    }

    @Test
    void twoSharedWordsDoGroup() throws Exception {
        createVideo("Amazing Nature Documentary", "https://example.com/1");
        createVideo("Amazing Nature Wildlife", "https://example.com/2");
        createVideo("Amazing Nature Mountains", "https://example.com/3");

        assertThat(collections.findAll()).extracting("name").containsExactly("Amazing Nature");
    }
    @Test
    @DisplayName("an existing collection is reused, never duplicated or renamed")
    void reusesAnExistingCollection() throws Exception {
        mockMvc.perform(post("/api/collections").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"funny cats\"}"))
                .andExpect(status().isCreated());

        createVideo("Funny Cats Playing", "https://example.com/1");
        createVideo("Funny Cats Sleeping", "https://example.com/2");

        // Still exactly one collection, still spelled the way the user typed it.
        assertThat(collections.findAll()).extracting("name").containsExactly("funny cats");
        assertThat(collectionsOf("Funny Cats Sleeping")).containsExactly("funny cats");
    }

    @Test
    @DisplayName("manual filing survives automatic grouping and is added to, not replaced")
    void manualCollectionsAreNeverRemoved() throws Exception {
        createVideo("Java Streams Basics", "https://example.com/1", "Java");
        createVideo("Java Streams Advanced", "https://example.com/2", "Java", "Tutorials");

        // The automatically detected group is appended...
        assertThat(collectionsOf("Java Streams Basics")).containsExactly("Java", "Java Streams");
        // ...and everything filed by hand is still there, in its original order.
        assertThat(collectionsOf("Java Streams Advanced"))
                .containsExactly("Java", "Tutorials", "Java Streams");
    }

    @Test
    @DisplayName("a video already filed under the same name is not listed twice")
    void doesNotDuplicateAnExistingManualAssignment() throws Exception {
        createVideo("Funny Cats Playing", "https://example.com/1", "funny cats");
        createVideo("Funny Cats Sleeping", "https://example.com/2");

        assertThat(collectionsOf("Funny Cats Playing")).containsExactly("funny cats");
        assertThat(collectionsOf("Funny Cats Sleeping")).containsExactly("funny cats");
        assertThat(collections.findAll()).extracting("name").containsExactly("funny cats");
    }

    @Test
    @DisplayName("the pre-existing collection endpoint still returns plain names")
    void existingCollectionEndpointIsUnchanged() throws Exception {
        createVideo("Funny Cats Playing", "https://example.com/1");
        createVideo("Funny Cats Sleeping", "https://example.com/2");

        mockMvc.perform(get("/api/collections"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", org.hamcrest.Matchers.hasSize(1)))
                .andExpect(jsonPath("$[0].name").value("Funny Cats"));
    }
}
