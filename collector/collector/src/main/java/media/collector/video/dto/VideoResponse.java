package media.collector.video.dto;

import java.time.Instant;
import java.util.List;
import media.collector.video.entity.Video;

/**
 * API representation of a {@link Video}.
 *
 * <p>Kept deliberately identical to the JSON the controllers produced before DTOs
 * were introduced ({@code id, title, url, thumbnail, platform, savedAt, favorite,
 * collections}) so existing clients keep working, while the persistence model is
 * now free to evolve without silently changing the contract.
 *
 * <p>{@code from(...)} must be called inside a transaction so the lazily loaded
 * element collection is initialised.
 */
public record VideoResponse(
        String id,
        String title,
        String url,
        String thumbnail,
        String platform,
        Instant savedAt,
        boolean favorite,
        List<String> collections) {

    public static VideoResponse from(Video video) {
        return new VideoResponse(
                video.getId(),
                video.getTitle(),
                video.getUrl(),
                video.getThumbnail(),
                video.getPlatform(),
                video.getSavedAt(),
                video.isFavorite(),
                List.copyOf(video.getCollections()));
    }
}