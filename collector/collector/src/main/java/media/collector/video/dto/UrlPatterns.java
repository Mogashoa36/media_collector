package media.collector.video.dto;

/**
 * Regular expressions shared by the video request DTOs.
 *
 * <p>Only {@code http(s)} links are accepted. Stored values are rendered by the
 * browser extension, so schemes such as {@code javascript:} must never be stored.
 */
final class UrlPatterns {

    /**
     * An absolute http or https URL, ignoring surrounding whitespace (the service
     * trims it). Blank is accepted here so a missing value reports only the
     * {@code @NotBlank} violation instead of two.
     */
    static final String HTTP_URL = "(?i)^\\s*(|https?://\\S+)\\s*$";

    /** Empty, an http(s) URL, or an image data URI (used for placeholder thumbnails). */
    static final String THUMBNAIL = "(?i)^\\s*(|https?://\\S+|data:image/\\S+)\\s*$";

    private UrlPatterns() {
    }
}
