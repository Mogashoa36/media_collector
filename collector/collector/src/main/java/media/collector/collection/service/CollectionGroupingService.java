package media.collector.collection.service;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import media.collector.collection.entity.Collection;
import media.collector.collection.repository.CollectionRepository;
import media.collector.video.dto.TitleCandidate;
import media.collector.video.entity.Video;
import media.collector.video.repository.VideoRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Derives a collection from a video's title when the title has company.
 *
 * <p>Grouping is <b>additive only</b>. This service can create a collection and it
 * can tell the caller to add a name, and that is the full extent of its authority:
 * it never renames, deletes, merges or replaces an existing collection, and it
 * never reports a collection to remove. A user's manual filing therefore cannot
 * be undone by anything that happens here.
 *
 * <p>A group is only formed once <em>two</em> videos agree, so a lone video never
 * invents a folder it will never fill. The rules themselves live in
 * {@link TitleGrouping}.
 */
@Service
public class CollectionGroupingService {

    private static final Logger log = LoggerFactory.getLogger("SERVICE");

    /**
     * How many prefix-matching titles to inspect per save.
     *
     * <p>The question is only ever "is there at least one sibling?", so a bounded
     * page answers it. This keeps the extra work a save performs constant instead of
     * growing with the library, which matters because grouping runs on every save.
     */
    private static final int CANDIDATE_SCAN_LIMIT = 50;

    private final VideoRepository videos;
    private final CollectionRepository collections;

    public CollectionGroupingService(VideoRepository videos, CollectionRepository collections) {
        this.videos = videos;
        this.collections = collections;
    }

    /**
     * Resolves the collection a title belongs in, creating it only if a sibling
     * video already agrees.
     *
     * <p>The returned name is the <b>existing</b> spelling when one is in use, so
     * grouping can never introduce "Funny Cats" beside a hand-filed "funny cats".
     * Callers add the name; they never replace their collection list with it.
     *
     * <p>The videos that were already saved are brought into the new group, so a
     * collection is never missing the video that started it. That is still purely
     * additive: a sibling gains a name, and nothing it already had is touched.
     *
     * @param title the video title to group
     * @return the collection to join, or empty when the video should stand alone
     */
    @Transactional
    public Optional<String> detectCollectionFor(String title) {
        Optional<String> key = TitleGrouping.groupingKey(title);
        if (key.isEmpty()) {
            // Fewer than two significant words: a single shared word is explicitly
            // not enough to form a collection.
            return Optional.empty();
        }
        Optional<String> proposed = TitleGrouping.proposedName(title);

        String firstWord = key.get().split(" ")[0];
        // Anchored at the start of the title: the key comes from the LEADING
        // significant words, so a title that merely contains them later is not a
        // sibling ("Ten Funny Cats" is not part of the "Funny Cats" group).
        List<TitleCandidate> candidates =
                videos.findByTitlePrefix(firstWord + "%", PageRequest.of(0, CANDIDATE_SCAN_LIMIT));

        // The exact two-word key is re-checked in Java, which is what keeps
        // "Amazing Cats" and "Amazing Dogs" apart even though both start "Amazing".
        List<String> siblingIds = candidates.stream()
                .filter(candidate -> key.get().equals(
                        TitleGrouping.groupingKey(candidate.title()).orElse(null)))
                .map(TitleCandidate::id)
                .toList();

        if (siblingIds.isEmpty()) {
            return Optional.empty();
        }

        String name = resolveOrCreate(proposed.get());
        backfillSiblings(siblingIds, name);
        log.info("[SERVICE] Automatic grouping matched '{}' -> collection: {}", proposed.get(), name);
        return Optional.of(name);
    }

    /**
     * Adds the group to videos that were saved before it existed.
     *
     * <p>Without this the first "Funny Cats" video would sit outside the "Funny Cats"
     * collection that its own second sibling created - visible, and wrong. Loaded
     * through the @EntityGraph variant so membership is initialised, and written
     * one save for the whole group rather than per video.
     */
    private void backfillSiblings(List<String> siblingIds, String name) {
        int added = 0;
        for (Video sibling : videos.findAllByIdIn(siblingIds)) {
            List<String> current = new ArrayList<>(sibling.getCollections());
            if (!containsIgnoringCase(current, name)) {
                current.add(name);
                sibling.setCollections(current);
                videos.save(sibling);
                added++;
            }
        }
        if (added > 0) {
            log.info("[SERVICE] Added {} earlier video(s) to the group", added);
        }
    }

    /**
     * Returns the name this proposal refers to, creating it only when genuinely new.
     *
     * <p>Two places can already hold the name, and the catalogue is checked first:
     * a row in the {@code collections} table, or a membership string on a video.
     * The second is not optional to check - {@code video_collections} holds plain
     * strings, so a name can be in use with no catalogue row at all, and creating
     * "Funny Cats" beside a hand-filed "funny cats" would double the folder.
     *
     * <p>Either way the existing spelling wins and no row is ever renamed, so
     * grouping cannot change a collection a user can already see.
     */
    private String resolveOrCreate(String proposed) {
        Optional<Collection> catalogued = collections.findByNameIgnoreCase(proposed);
        if (catalogued.isPresent()) {
            log.info("[SERVICE] Reusing existing collection: {}", catalogued.get().getName());
            return catalogued.get().getName();
        }
        // No row, but the name may still be attached to a video. Adopt that spelling
        // and materialise a row for it, so the folder is listable and deletable.
        String spelling = videos.findCollectionNameSpellings(proposed).stream()
                .findFirst()
                .orElse(proposed);
        log.info("[SERVICE] {} collection: {}", spelling.equals(proposed) ? "Creating" : "Reusing", spelling);
        return collections.save(new Collection(spelling)).getName();
    }

    private static boolean containsIgnoringCase(List<String> values, String candidate) {
        return values.stream().anyMatch(value -> value.equalsIgnoreCase(candidate));
    }
}
