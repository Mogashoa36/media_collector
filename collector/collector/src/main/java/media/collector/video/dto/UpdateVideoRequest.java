package media.collector.video.dto;

import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.List;

/**
 * Body of {@code PATCH /api/videos/{id}}. Every field is optional: {@code null}
 * means "leave unchanged", which is what PATCH semantics require.
 */
public record UpdateVideoRequest(
        @Size(min = 1, max = 500, message = "title must be between 1 and 500 characters")
        String title,

        @Size(min = 1, max = 2048, message = "url must be between 1 and 2048 characters")
        @Pattern(regexp = UrlPatterns.HTTP_URL, message = "url must start with http:// or https://")
        String url,

        @Size(max = 2048, message = "thumbnail must be at most 2048 characters")
        @Pattern(regexp = UrlPatterns.THUMBNAIL, message = "thumbnail must be an http(s) URL or an image data URI")
        String thumbnail,

        @Size(min = 1, max = 50, message = "platform must be between 1 and 50 characters")
        String platform,

        Boolean favorite,

        @Size(max = 50, message = "a video may belong to at most 50 collections")
        List<@Size(max = 100, message = "collection names must be at most 100 characters") String> collections) {
}
