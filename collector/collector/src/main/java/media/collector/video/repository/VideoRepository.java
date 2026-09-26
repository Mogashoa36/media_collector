package media.collector.video.repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import media.collector.video.dto.TitleCandidate;
import media.collector.video.entity.Video;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/**
 * Data access for {@link Video}. Contains queries only — no business rules.
 *
 * <p>Every read that must include the video's collection membership declares an
 * {@link EntityGraph}. {@code Video.collections} is {@code LAZY}, so without the
 * graph Hibernate issues one extra {@code SELECT} per row (the classic N+1);
 * with it the whole result set arrives in a single round trip.
 */
public interface VideoRepository extends JpaRepository<Video, String> {

    @Override
    @EntityGraph(attributePaths = "collections")
    Optional<Video> findById(String id);

    @EntityGraph(attributePaths = "collections")
    List<Video> findAllByOrderBySavedAtDesc();

    @EntityGraph(attributePaths = "collections")
    List<Video> findAllByIdIn(Collection<String> ids);

    /**
     * Finds a video already stored under the same URL.
     *
     * <p>The extension dedupes on the canonical page URL, and {@code url} is the
     * column that stores it, so this is the same comparison the browser used to
     * make locally - just enforced where every client has to pass through.
     */
    Optional<Video> findFirstByUrl(String url);

    /**
     * Selects only the matching identifiers so the page can be paged cheaply in SQL.
     *
     * <p>Paging the full rows would either multiply them (a video in three
     * collections) or force Hibernate to fetch the collection in memory. Paging
     * ids first and hydrating them with {@link #findAllByIdIn(Collection)} keeps
     * both the count query and the page query correct and index-friendly.
     *
     * <p>Any filter may be {@code null}, meaning "do not filter on this field".
     */
    @Query("""
            select v.id from Video v
            where (:query is null or lower(v.title) like :query escape '\\' or lower(v.platform) like :query escape '\\')
              and (:platform is null or v.platform = :platform)
              and (:favorite is null or v.favorite = :favorite)
              and (:collection is null or exists (
                    select 1 from Video v2 join v2.collections c where v2 = v and c = :collection))
            """)
    Page<String> searchIds(@Param("query") String query,
            @Param("platform") String platform,
            @Param("favorite") Boolean favorite,
            @Param("collection") String collection,
            Pageable pageable);

    /**
     * Candidate videos whose title starts with a given word, for grouping.
     *
     * <p>This is a cheap <b>prefilter</b>, not the grouping decision: matching on a
     * leading word alone would put "Amazing Cats" next to "Amazing Dogs", which is
     * exactly the false positive grouping must avoid. The caller re-checks every
     * candidate against the full two-word key in Java, so the answer is exact
     * while the database still only has to look at a narrow slice of titles.
     *
     * <p>The pattern needs no {@code escape} clause: it is built from a word that
     * {@link media.collector.collection.service.TitleGrouping} has already reduced
     * to letters and digits, so it cannot contain {@code %} or {@code _}.
     *
     * <p>{@code Pageable} bounds the scan. Only "is there at least one sibling?"
     * is asked, so inspecting a page of candidates is enough and the cost of a
     * save stays flat as the library grows.
     */
    @Query("""
            select new media.collector.video.dto.TitleCandidate(v.id, v.title)
            from Video v
            where lower(v.title) like :prefix
            """)
    List<TitleCandidate> findByTitlePrefix(@Param("prefix") String prefix, Pageable limit);

    /**
     * Every distinct spelling of a collection name that is actually in use, ignoring case.
     *
     * <p>Needed because {@code video_collections} stores plain strings rather than a
     * foreign key, so a collection can exist on a video with no row in
     * {@code collections} at all - a user who typed the name into a save request, or
     * one left orphaned by a collection deletion. Without this, automatic grouping
     * would create "Funny Cats" beside a hand-filed "funny cats" and quietly double
     * the folder.
     */
    @Query("""
            select distinct c from Video v join v.collections c
            where lower(c) = lower(:name)
            """)
    List<String> findCollectionNameSpellings(@Param("name") String name);
}