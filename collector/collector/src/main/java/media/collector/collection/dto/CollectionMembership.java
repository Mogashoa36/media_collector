package media.collector.collection.dto;

import java.time.Instant;

/**
 * One row of a video's collection membership, used to build collection previews.
 *
 * <p>Exists as a constructor-expression projection so the whole preview can be
 * assembled from a <em>single</em> query. Fetching per collection would be the
 * N+1 this codebase already avoids elsewhere, and the row is deliberately narrow
 * - only the four fields a preview tile needs, never the video body.
 *
 * @param collectionName owning collection
 * @param videoId        member video, so a client can match it against its own view state
 * @param thumbnail      stored thumbnail URL; the client prefers a richer local
 *                       candidate when the record carries one
 * @param savedAt        used for ordering; the two most recent members win
 */
public record CollectionMembership(
        String collectionName,
        String videoId,
        String thumbnail,
        Instant savedAt) {
}
