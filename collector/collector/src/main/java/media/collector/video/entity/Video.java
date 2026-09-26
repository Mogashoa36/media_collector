package media.collector.video.entity;

import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/**
 * A saved video and the metadata VideoVault extracted for it.
 *
 * <p>Design notes:
 * <ul>
 *   <li>{@code collections} is {@link FetchType#LAZY} on purpose. It used to be
 *       {@code EAGER}, which made {@code SELECT * FROM videos} issue one extra
 *       query per row. Lists are now loaded through an {@code @EntityGraph} on the
 *       repository, so the same data still arrives in a single round trip.</li>
 *   <li>{@code idx_videos_saved_at} backs the default "newest first" ordering;
 *       without it every gallery load sorts the whole table.</li>
 *   <li>The constructor and setters defensively copy collection lists so callers
 *       can never mutate the element-collection backing a managed entity.</li>
 * </ul>
 */
@Entity
@Table(
        name = "videos",
        indexes = {
            @Index(name = "idx_videos_saved_at", columnList = "saved_at"),
            @Index(name = "idx_videos_platform", columnList = "platform")
        })
public class Video {

    @Id
    @Column(length = 64, nullable = false, updatable = false)
    private String id;

    @Column(nullable = false, length = 500)
    private String title;

    @Column(nullable = false, length = 2048)
    private String url;

    @Column(length = 2048)
    private String thumbnail;

    @Column(nullable = false, length = 50)
    private String platform;

    @Column(name = "saved_at", nullable = false)
    private Instant savedAt;

    @Column(nullable = false)
    private boolean favorite;

    @ElementCollection(fetch = FetchType.LAZY)
    @CollectionTable(
            name = "video_collections",
            joinColumns = @JoinColumn(name = "video_id"),
            // Indexed from both directions on purpose: grouping a collection's
            // members (the collections view, and the previews query) reads
            // collection_name, while deleting a video's memberships reads video_id.
            indexes = {
                @Index(name = "idx_video_collections_video_id", columnList = "video_id"),
                @Index(name = "idx_video_collections_name", columnList = "collection_name")})
    @Column(name = "collection_name", length = 100)
    private List<String> collections = new ArrayList<>();

    protected Video() {
        // Required by JPA.
    }

    public Video(String id, String title, String url, String thumbnail, String platform,
            Instant savedAt, boolean favorite, List<String> collections) {
        this.id = id;
        this.title = title;
        this.url = url;
        this.thumbnail = thumbnail;
        this.platform = platform;
        this.savedAt = savedAt;
        this.favorite = favorite;
        this.collections = copyOf(collections);
    }

    private static List<String> copyOf(List<String> source) {
        return source == null ? new ArrayList<>() : new ArrayList<>(source);
    }

    public String getId() {
        return id;
    }

    public String getTitle() {
        return title;
    }

    public void setTitle(String title) {
        this.title = title;
    }

    public String getUrl() {
        return url;
    }

    public void setUrl(String url) {
        this.url = url;
    }

    public String getThumbnail() {
        return thumbnail;
    }

    public void setThumbnail(String thumbnail) {
        this.thumbnail = thumbnail;
    }

    public String getPlatform() {
        return platform;
    }

    public void setPlatform(String platform) {
        this.platform = platform;
    }

    public Instant getSavedAt() {
        return savedAt;
    }

    public boolean isFavorite() {
        return favorite;
    }

    public void setFavorite(boolean favorite) {
        this.favorite = favorite;
    }

    /**
     * Returns the live element-collection so JPA can initialise it inside a
     * transaction. Callers must copy before mutating; {@link #setCollections(List)}
     * is the supported way to change membership.
     */
    public List<String> getCollections() {
        return collections;
    }

    public void setCollections(List<String> collections) {
        this.collections = copyOf(collections);
    }

    @Override
    public boolean equals(Object other) {
        if (this == other) {
            return true;
        }
        if (!(other instanceof Video video)) {
            return false;
        }
        return Objects.equals(this.id, video.id);
    }

    @Override
    public int hashCode() {
        return Objects.hashCode(id);
    }

    @Override
    public String toString() {
        return "Video[id=" + id + ", platform=" + platform + "]";
    }
}