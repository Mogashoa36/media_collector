package media.collector.collection.service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import media.collector.collection.dto.CollectionMembership;
import media.collector.collection.dto.CollectionPreview;
import media.collector.collection.dto.CollectionResponse;
import media.collector.collection.dto.CollectionSummaryResponse;
import media.collector.collection.entity.Collection;
import media.collector.collection.repository.CollectionRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Business logic for collections. */
@Service
@Transactional(readOnly = true)
public class CollectionService {

    private final CollectionRepository collections;

    public CollectionService(CollectionRepository collections) {
        this.collections = collections;
    }

    public List<CollectionResponse> findAll() {
        return collections.findAll().stream().map(CollectionResponse::from).toList();
    }

    /**
     * One row per collection: how many videos it holds and the newest members to
     * use as its preview.
     *
     * <p>Two queries total, not one per collection. The membership scan comes back
     * already ordered by name then newest-first, so previews are simply the first
     * {@link CollectionPreview#MAX_PREVIEWS} rows of each name - no second sort, no
     * per-collection round trip.
     *
     * <p>Both sources of names are reported, because each covers a case the other
     * misses:
     * <ul>
     *   <li>a name in the catalogue with no members still appears, with a zero
     *       count - a user who created "Tutorials" and has not filed anything in it
     *       should still see it, and hiding it would look like data loss;</li>
     *   <li>a name that exists only as membership on a video also appears, because
     *       {@code video_collections} stores plain strings rather than a foreign
     *       key, so such names are reachable in practice - notably the orphans left
     *       behind when a collection is deleted. Reporting the videos that actually
     *       carry a name beats reporting an empty catalogue.</li>
     * </ul>
     */
    public List<CollectionSummaryResponse> findSummaries() {
        Map<String, List<CollectionPreview>> previewsByCollection = new LinkedHashMap<>();
        Map<String, Long> countsByCollection = new LinkedHashMap<>();
        for (CollectionMembership membership : collections.findAllMemberships()) {
            String name = membership.collectionName();
            countsByCollection.merge(name, 1L, Long::sum);
            List<CollectionPreview> previews =
                    previewsByCollection.computeIfAbsent(name, key -> new ArrayList<>());
            if (previews.size() < CollectionPreview.MAX_PREVIEWS) {
                previews.add(new CollectionPreview(membership.videoId(), membership.thumbnail()));
            }
        }

        // TreeSet: sorted by natural order, and de-duplicated for free when a name
        // is both in the catalogue and on some video.
        Set<String> names = new TreeSet<>(countsByCollection.keySet());
        collections.findAll().forEach(collection -> names.add(collection.getName()));

        return names.stream()
                .map(name -> new CollectionSummaryResponse(
                        name,
                        countsByCollection.getOrDefault(name, 0L),
                        previewsByCollection.getOrDefault(name, List.of())))
                .toList();
    }

    @Transactional
    public CollectionResponse create(String name) {
        String normalized = name.trim();
        // Idempotent: re-creating an existing collection is a no-op rather than an error,
        // which keeps the popup's "create while renaming" flow safe.
        return CollectionResponse.from(collections.save(new Collection(normalized)));
    }

    /**
     * Deletes a collection if present. Kept deliberately idempotent (always
     * {@code 204}) because the popup calls it opportunistically.
     */
    @Transactional
    public void delete(String name) {
        if (collections.existsById(name)) {
            collections.deleteById(name);
        }
    }
}