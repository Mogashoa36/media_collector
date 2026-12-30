package media.collector.video.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.List;

/**
 * Body of {@code POST /api/videos}.
 *
 * <p>Sizes mirror the {@code videos} table columns so oversized input is rejected
 * with {@code 400} instead of surfacing as a database error.
 */
public record CreateVideoRequest(
        @NotBlank
        @Size(max = 500, message = "title must be at most 500 characters")
        String title,

        @NotBlank
        @Size(max = 2048, message = "url must be at most 2048 characters")
        @Pattern(regexp = UrlPatterns.HTTP_URL, message = "url must start with http:// or https://")
        String url,

        @Size(max = 2048, message = "thumbnail must be at most 2048 characters")
        @Pattern(regexp = UrlPatterns.THUMBNAIL, message = "thumbnail must be an http(s) URL or an image data URI")
        String thumbnail,

        @NotBlank
        @Size(max = 50, message = "platform must be at most 50 characters")
        String platform,

        @Size(max = 50, message = "a video may belong to at most 50 collections")
        List<@Size(max = 100, message = "collection names must be at most 100 characters") String> collections) {

    public CreateVideoRequest {
        thumbnail = trimToNull(thumbnail);
    }

    private static String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }
}