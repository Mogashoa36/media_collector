package media.collector.collection.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Optional;
import media.collector.collection.entity.Collection;
import media.collector.collection.repository.CollectionRepository;
import media.collector.video.dto.TitleCandidate;
import media.collector.video.repository.VideoRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Pageable;

/**
 * Grouping decisions in isolation.
 *
 * <p>Covers the behaviour that must never regress: a group is only formed with
 * company, an existing collection is reused rather than duplicated, and the
 * candidate scan stays bounded.
 */
@ExtendWith(MockitoExtension.class)
class CollectionGroupingServiceTest {

    @Mock
    private VideoRepository videos;

    @Mock
    private CollectionRepository collections;

    @InjectMocks
    private CollectionGroupingService service;

    private void candidates(String... titles) {
        when(videos.findByTitlePrefix(any(String.class), any(Pageable.class)))
                .thenReturn(List.of(titles).stream().map(title -> new TitleCandidate(title, title)).toList());
    }

    @Test
    void groupsWhenASiblingAlreadySharesTheTwoWordKey() {
        candidates("Funny Cats Playing Outside");

        when(collections.findByNameIgnoreCase("Funny Cats")).thenReturn(Optional.empty());
        when(collections.save(any(Collection.class)))
                .thenAnswer(invocation -> invocation.getArgument(0));

        assertEquals(Optional.of("Funny Cats"), service.detectCollectionFor("Funny Cats Sleeping"));
    }

    @Test
    void doesNotGroupALoneVideo() {
        // Nothing saved yet, so there is no sibling for this title to agree with.
        candidates();

        // One video is not a pattern, so nothing is created.
        assertEquals(Optional.empty(), service.detectCollectionFor("Amazing Nature Wildlife"));
        verify(collections, never()).save(any(Collection.class));
    }

    @Test
    @org.junit.jupiter.api.DisplayName("a third video joins the group the first two formed")
    void everyFurtherMatchingVideoJoinsTheSameGroup() {
        candidates("Amazing Nature Documentary", "Amazing Nature Wildlife");

        when(collections.findByNameIgnoreCase("Amazing Nature")).thenReturn(Optional.of(new Collection("Amazing Nature")));

        assertEquals(Optional.of("Amazing Nature"), service.detectCollectionFor("Amazing Nature Mountains"));
        // Reused, not created a second time.
        verify(collections, never()).save(any(Collection.class));
    }

    @Test
    void doesNotGroupOnASingleSharedWord() {
        candidates("Amazing Cats");

        assertEquals(Optional.empty(), service.detectCollectionFor("Amazing Dogs"));
        verify(collections, never()).save(any(Collection.class));
    }

    @Test
    @org.junit.jupiter.api.DisplayName("reuses the existing collection instead of creating a near-duplicate")
    void reusesAnExistingCollectionWhateverItsCasing() {
        candidates("Funny Cats Playing");

        when(collections.findByNameIgnoreCase("Funny Cats"))
                .thenReturn(Optional.of(new Collection("funny cats")));

        // The stored spelling wins, so one group never exists twice.
        assertEquals(Optional.of("funny cats"), service.detectCollectionFor("Funny Cats Sleeping"));
        verify(collections, never()).save(any(Collection.class));
    }

    @Test
    void ignoresTitlesWithFewerThanTwoSignificantWords() {
        assertEquals(Optional.empty(), service.detectCollectionFor("Amazing"));
        assertEquals(Optional.empty(), service.detectCollectionFor(""));
        assertEquals(Optional.empty(), service.detectCollectionFor(null));

        // No query at all: the title cannot group, so there is nothing to look up.
        verify(videos, never()).findByTitlePrefix(any(String.class), any(Pageable.class));
    }

    @Test
    @org.junit.jupiter.api.DisplayName("scans by leading word, bounded, so a save stays cheap")
    void boundsTheCandidateScan() {
        candidates("Funny Cats Playing");

        when(collections.findByNameIgnoreCase("Funny Cats")).thenReturn(Optional.of(new Collection("Funny Cats")));

        service.detectCollectionFor("Funny Cats Sleeping");

        var captor = org.mockito.ArgumentCaptor.forClass(String.class);
        verify(videos).findByTitlePrefix(captor.capture(), any(Pageable.class));
        // Anchored at the start of the title, and built from a punctuation-free word
        // so it needs no LIKE escape.
        assertEquals("funny%", captor.getValue());
    }

    @Test
    void aGroupSurvivesCaseAndPunctuationDrift() {
        candidates("FUNNY-CATS playing!");

        when(collections.findByNameIgnoreCase("Funny Cats")).thenReturn(Optional.of(new Collection("Funny Cats")));

        assertTrue(service.detectCollectionFor("funny cats sleeping").isPresent());
    }
}
