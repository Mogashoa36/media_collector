package media.collector.video.dto;

/**
 * Minimal title projection used to find videos that might share a grouping key.
 *
 * <p>Only {@code id} and {@code title} are selected, so the candidate scan stays
 * cheap: it runs on every save and must not pull whole rows - or worse, their
 * collection memberships - through an {@code @EntityGraph}.
 */
public record TitleCandidate(String id, String title) {
}
