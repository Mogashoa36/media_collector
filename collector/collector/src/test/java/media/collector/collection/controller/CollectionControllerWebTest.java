package media.collector.collection.controller;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import media.collector.collection.repository.CollectionRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

/** HTTP contract for {@code /api/collections}. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class CollectionControllerWebTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private CollectionRepository collections;

    @BeforeEach
    void reset() {
        collections.deleteAll();
    }

    @Test
    void createsListsAndDeletesCollections() throws Exception {
        mockMvc.perform(post("/api/collections").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Java\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.name").value("Java"));

        mockMvc.perform(get("/api/collections"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", org.hamcrest.Matchers.hasSize(1)))
                .andExpect(jsonPath("$[0].name").value("Java"));

        mockMvc.perform(delete("/api/collections/{name}", "Java")).andExpect(status().isNoContent());
        mockMvc.perform(get("/api/collections"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", org.hamcrest.Matchers.hasSize(0)));
    }

    @Test
    void blankNameIsRejected() throws Exception {
        mockMvc.perform(post("/api/collections").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"   \"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.violations[0].field").value("name"));
    }

    @Test
    void deletingMissingCollectionIsIdempotent() throws Exception {
        mockMvc.perform(delete("/api/collections/{name}", "Nope")).andExpect(status().isNoContent());
    }

    /**
     * Documents current behaviour: collection membership is stored as plain strings
     * in {@code video_collections}, not as a foreign key, so deleting a collection
     * leaves the name behind on the videos that referenced it.
     *
     * <p>Pinned deliberately so the behaviour is visible rather than accidental. If
     * cascade-cleanup is ever added, this test is the place to flip.
     */
    @Test
    void deletingCollectionLeavesStaleMembershipOnVideos() throws Exception {
        mockMvc.perform(post("/api/collections").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Java\"}"))
                .andExpect(status().isCreated());

        mockMvc.perform(post("/api/videos").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Talk\",\"url\":\"https://example.com/v\","
                                + "\"platform\":\"YouTube\",\"collections\":[\"Java\"]}"))
                .andExpect(status().isCreated());

        mockMvc.perform(delete("/api/collections/{name}", "Java")).andExpect(status().isNoContent());

        // The collection is gone from the catalogue...
        mockMvc.perform(get("/api/collections"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", org.hamcrest.Matchers.hasSize(0)));

        // ...but the video still carries the orphaned name.
        mockMvc.perform(get("/api/videos"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].collections", org.hamcrest.Matchers.contains("Java")));
    }
}