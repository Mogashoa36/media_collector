package media.collector.collection.dto;

/**
 * One preview tile in a collection card.
 *
 * <p>A collection card shows at most {@link #MAX_PREVIEWS} of these - the two
 * most recently saved member videos. The list is never longer than that, so a
 * card has a fixed height and the grid does not reflow as collections grow.
 *
 * @param videoId   member video, so the client can cross-reference view state
 * @param thumbnail best thumbnail URL the server holds for that video
 */
public record CollectionPreview(String videoId, String thumbnail) {

    /** Number of preview tiles per collection card. */
    public static final int MAX_PREVIEWS = 2;
}
