package media.collector.video.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import media.collector.collection.service.CollectionGroupingService;
import media.collector.exception.DuplicateVideoException;
import media.collector.exception.ResourceNotFoundException;
import media.collector.video.dto.CreateVideoRequest;
import media.collector.video.dto.PageResponse;
import media.collector.video.dto.UpdateVideoRequest;
import media.collector.video.dto.VideoResponse;
import media.collector.video.entity.Video;
import media.collector.video.repository.VideoRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;

@ExtendWith(MockitoExtension.class)
class VideoServiceTest {

    @Mock
    private VideoRepository videos;

    /**
     * Automatic grouping is a separate collaborator, mocked here so these tests
     * keep asserting only what {@link VideoService} itself guarantees. Mockito
     * answers {@code Optional}-returning methods with {@code Optional.empty()},
     * which is the "these titles do not group" answer - the real matching rules are
     * covered by {@code TitleGroupingTest} and
     * {@code CollectionGroupingServiceTest}.
     */
    @Mock
    private CollectionGroupingService grouping;

    @InjectMocks
    private VideoService service;

    @Test
    void returnsVideosInSavedOrder() {
        when(videos.findAllByOrderBySavedAtDesc()).thenReturn(List.of(video(false)));

        List<VideoResponse> result = service.findAll();

        assertEquals(1, result.size());
        assertEquals("id", result.get(0).id());
        verify(videos).findAllByOrderBySavedAtDesc();
    }

    @Test
    void getsVideoById() {
        when(videos.findById("id")).thenReturn(Optional.of(video(false)));

        assertEquals("id", service.findById("id").id());
    }

    @Test
    void missingVideoThrowsNotFound() {
        when(videos.findById("missing")).thenReturn(Optional.empty());

        ResourceNotFoundException exception = assertThrows(ResourceNotFoundException.class,
                () -> service.findById("missing"));

        assertTrue(exception.getMessage().contains("missing"));
    }

    @Test
    void rejectsASecondSaveForTheSameUrl() {
        Video existing = video(false);
        when(videos.findFirstByUrl("url")).thenReturn(Optional.of(existing));

        DuplicateVideoException thrown = assertThrows(DuplicateVideoException.class,
                () -> service.create(new CreateVideoRequest("Title", "url", "thumb", "site", List.of())));

        // The stored record travels with the error so the client can offer to
        // update it instead of making the user re-enter everything.
        assertEquals("id", thrown.getExisting().id());
        assertTrue(thrown.getMessage().contains("already saved"));
        verify(videos, never()).save(any(Video.class));
    }

    @Test
    void duplicateDetectionComparesTheTrimmedUrl() {
        when(videos.findFirstByUrl("https://example.test")).thenReturn(Optional.empty());
        when(videos.save(any(Video.class))).thenAnswer(invocation -> invocation.getArgument(0));

        service.create(new CreateVideoRequest("Title", "  https://example.test  ", null, "site", null));

        // Untrimmed input must not slip past the check and create a duplicate.
        verify(videos).findFirstByUrl("https://example.test");
    }
    @Test
    void savesVideoWithGeneratedIdAndDefaults() {
        when(videos.save(any(Video.class))).thenAnswer(invocation -> invocation.getArgument(0));

        VideoResponse saved = service.create(
                new CreateVideoRequest("Title", "url", "thumb", "site", List.of("Collection")));

        assertNotNull(saved.id());
        assertFalse(saved.savedAt().isAfter(Instant.now()));
        assertEquals("Title", saved.title());
        assertEquals("url", saved.url());
        assertEquals("thumb", saved.thumbnail());
        assertEquals("site", saved.platform());
        assertEquals(List.of("Collection"), saved.collections());
        assertFalse(saved.favorite());
    }

    @Test
    void trimsInputAndNormalisesBlankThumbnail() {
        when(videos.save(any(Video.class))).thenAnswer(invocation -> invocation.getArgument(0));

        VideoResponse saved = service.create(
                new CreateVideoRequest("  Title  ", "  https://example.test  ", "   ", "  YouTube ", null));

        assertEquals("Title", saved.title());
        assertEquals("https://example.test", saved.url());
        assertEquals("YouTube", saved.platform());
        assertEquals(List.of(), saved.collections());
    }

    @Test
    void updatesOnlyProvidedFields() {
        Video existing = video(false);
        when(videos.findById("id")).thenReturn(Optional.of(existing));
        when(videos.save(existing)).thenReturn(existing);

        VideoResponse result = service.update("id",
                new UpdateVideoRequest("New title", null, null, null, true, List.of("New")));

        assertEquals("id", result.id());
        assertEquals("New title", existing.getTitle());
        assertEquals("url", existing.getUrl());
        assertEquals("thumb", existing.getThumbnail());
        assertEquals("site", existing.getPlatform());
        assertTrue(existing.isFavorite());
        assertEquals(List.of("New"), existing.getCollections());
    }

    @Test
    void updateDeduplicatesAndTrimsCollections() {
        Video existing = video(false);
        when(videos.findById("id")).thenReturn(Optional.of(existing));
        when(videos.save(existing)).thenReturn(existing);

        service.update("id", new UpdateVideoRequest(null, null, null, null, null,
                List.of(" Java ", "Java", "", "  ")));

        assertEquals(List.of("Java"), existing.getCollections());
    }

    @Test
    void togglesFavoriteAndDeletesVideo() {
        Video existing = video(false);
        when(videos.findById("id")).thenReturn(Optional.of(existing));
        when(videos.save(existing)).thenReturn(existing);

        assertTrue(service.toggleFavorite("id").favorite());
        service.delete("id");

        verify(videos).delete(existing);
    }

    @Test
    void deleteDoesNotCallRepositoryForMissingVideo() {
        when(videos.findById("missing")).thenReturn(Optional.empty());

        assertThrows(ResourceNotFoundException.class, () -> service.delete("missing"));

        verify(videos, never()).delete(any(Video.class));
    }

    @Test
    void searchReturnsPageInRequestedOrder() {
        Video first = new Video("1", "First", "u1", null, "YouTube", Instant.EPOCH, false, List.of("Java"));
        Video second = new Video("2", "Second", "u2", null, "Vimeo", Instant.EPOCH, false, List.of());
        when(videos.searchIds(any(), any(), any(), any(), any()))
                .thenReturn(new PageImpl<>(List.of("2", "1"), PageRequest.of(0, 20), 2));
        // findAllByIdIn gives no ordering guarantee, so the service must restore it.
        when(videos.findAllByIdIn(List.of("2", "1"))).thenReturn(List.of(first, second));

        PageResponse<VideoResponse> page = service.search(null, null, null, null, PageRequest.of(0, 20));

        assertEquals(List.of("2", "1"), page.content().stream().map(VideoResponse::id).toList());
        assertEquals(2, page.totalElements());
    }

    @Test
    void searchBuildsLikePatternAndSkipsHydrationForEmptyPage() {
        when(videos.searchIds(any(), any(), any(), any(), any()))
                .thenReturn(new PageImpl<>(List.of(), PageRequest.of(0, 20), 0));

        PageResponse<VideoResponse> page = service.search("  LoFi  ", null, null, null, PageRequest.of(0, 20));

        assertTrue(page.content().isEmpty());
        verify(videos).searchIds(eq("%lofi%"), isNull(), isNull(), isNull(), any());
        verify(videos, never()).findAllByIdIn(any());
    }

    @Test
    void searchEscapesWildcardCharactersInTheQuery() {
        when(videos.searchIds(any(), any(), any(), any(), any()))
                .thenReturn(new PageImpl<>(List.of(), PageRequest.of(0, 20), 0));

        service.search("100% _cotton\\", null, null, null, PageRequest.of(0, 20));

        // Without escaping these would act as wildcards and match every row.
        verify(videos).searchIds(eq("%100\\% \\_cotton\\\\%"), isNull(), isNull(), isNull(), any());
    }

    @Test
    void searchClampsOversizedPageRequests() {
        when(videos.searchIds(any(), any(), any(), any(), any()))
                .thenReturn(new PageImpl<>(List.of(), PageRequest.of(0, 200), 0));

        service.search(null, null, null, null, PageRequest.of(0, 5000, Sort.by(Sort.Direction.DESC, "savedAt")));

        verify(videos).searchIds(any(), any(), any(), any(),
                argThat(pageable -> pageable.getPageSize() == 200));
    }

    @Test
    @org.junit.jupiter.api.DisplayName("automatic grouping is added to the request's collections, never instead of them")
    void createKeepsManualCollectionsWhenGroupingAddsOne() {
        when(videos.findFirstByUrl(any())).thenReturn(Optional.empty());
        when(videos.save(any(Video.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(grouping.detectCollectionFor("Java Streams Advanced"))
                .thenReturn(Optional.of("Java Streams"));

        VideoResponse created = service.create(
                new CreateVideoRequest("Java Streams Advanced", "https://example.com/a", null,
                        "YouTube", List.of("Java", "Tutorials")));

        // Manual filing first and unchanged; the detected group is appended.
        assertEquals(List.of("Java", "Tutorials", "Java Streams"), created.collections());
    }

    @Test
    @org.junit.jupiter.api.DisplayName("a collection the video already has is not added twice")
    void createDoesNotDuplicateAnExistingCollectionWhateverItsCasing() {
        when(videos.findFirstByUrl(any())).thenReturn(Optional.empty());
        when(videos.save(any(Video.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(grouping.detectCollectionFor("Funny Cats Playing"))
                .thenReturn(Optional.of("Funny Cats"));

        VideoResponse created = service.create(
                new CreateVideoRequest("Funny Cats Playing", "https://example.com/b", null,
                        "YouTube", List.of("funny cats")));

        assertEquals(List.of("funny cats"), created.collections());
    }

    @Test
    void createLeavesCollectionsAloneWhenNothingGroups() {
        when(videos.findFirstByUrl(any())).thenReturn(Optional.empty());
        when(videos.save(any(Video.class))).thenAnswer(invocation -> invocation.getArgument(0));

        VideoResponse created = service.create(
                new CreateVideoRequest("Solo Video", "https://example.com/c", null,
                        "YouTube", List.of("Java")));

        assertEquals(List.of("Java"), created.collections());
    }

    private Video video(boolean favorite) {
        return new Video("id", "Title", "url", "thumb", "site", Instant.EPOCH, favorite, List.of("Collection"));
    }
}