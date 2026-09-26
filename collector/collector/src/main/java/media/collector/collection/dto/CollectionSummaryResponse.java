package media.collector.collection.dto;

import java.util.List;

/**
 * API representation of a collection in the collections view.
 *
 * <p>Answers the three questions that view asks - how many videos does it hold,
 * what should the card look like, and which videos are in it - without shipping
 * the full video records behind those numbers.
 *
 * <p><b>Deliberately absent: a "new" count.</b> "New" means <em>never viewed</em>,
 * and view state is per-device (the extension keeps it in {@code localStorage} -
 * see {@code js/viewed.js}). The server has no way to know it, so the count is
 * computed client-side from {@link #previews()} plus the client's own library.
 * Inventing a server-side equivalent would be a second, conflicting source of
 * truth for the same badge.
 *
 * @param name       collection name (the natural key)
 * @param videoCount total members, including ones with no usable thumbnail
 * @param previews   up to {@link CollectionPreview#MAX_PREVIEWS} newest members
 */
public record CollectionSummaryResponse(
        String name,
        long videoCount,
        List<CollectionPreview> previews) {

    public CollectionSummaryResponse {
        previews = List.copyOf(previews);
    }
}
