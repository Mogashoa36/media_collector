package media.collector.exception;

import media.collector.video.dto.VideoResponse;

/**
 * Thrown when a save would create a second record for a video already stored.
 *
 * <p>Duplicate detection is a server concern: the browser extension can be
 * offline, stale, or simply not running, so a check that only happens in the
 * client cannot be trusted. The existing video is carried on the exception so
 * the handler can answer {@code 409} with the stored record attached, letting
 * the caller offer "update instead of save" without a second round trip.
 */
public class DuplicateVideoException extends RuntimeException {

    private final transient VideoResponse existing;

    public DuplicateVideoException(String message, VideoResponse existing) {
        super(message);
        this.existing = existing;
    }

    /** The already-stored video, so the client can reconcile rather than re-query. */
    public VideoResponse getExisting() {
        return existing;
    }
}
