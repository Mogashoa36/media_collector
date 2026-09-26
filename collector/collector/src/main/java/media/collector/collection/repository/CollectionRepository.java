package media.collector.collection.repository;

import java.util.List;
import java.util.Optional;
import media.collector.collection.dto.CollectionMembership;
import media.collector.collection.entity.Collection;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Data access for {@link Collection} — the primary key is the collection name. */
public interface CollectionRepository extends JpaRepository<Collection, String> {

    /**
     * Finds a collection by name regardless of case.
     *
     * <p>Automatic grouping proposes a name derived from a title ("Funny Cats"), so
     * the same group can arrive spelled "funny cats". Without this lookup every
     * casing would create a separate collection and the library would fill with
     * near-duplicates. Reusing the row that is already there is what keeps grouping
     * additive instead of destructive.
     */
    @Query("select c from Collection c where lower(c.name) = lower(:name)")
    Optional<Collection> findByNameIgnoreCase(@Param("name") String name);

    /**
     * Every (collection, member) pair with just enough data to draw a preview.
     *
     * <p>One query for the whole collections view. Ordering by
     * {@code collectionName, savedAt desc} means the service can take the first
     * {@link media.collector.collection.dto.CollectionPreview#MAX_PREVIEWS} rows per
     * collection and know they are the most recent members. The alternative -
     * calling this per collection - is the N+1 pattern this codebase already
     * avoids for {@code Video.collections}.
     *
     * <p>Returns membership rows rather than {@code Video} entities, so collection
     * laziness is never in play here and the scan cannot cascade into extra
     * queries.
     */
    @Query("""
            select new media.collector.collection.dto.CollectionMembership(c, v.id, v.thumbnail, v.savedAt)
            from Video v join v.collections c
            order by c asc, v.savedAt desc
            """)
    List<CollectionMembership> findAllMemberships();
}
