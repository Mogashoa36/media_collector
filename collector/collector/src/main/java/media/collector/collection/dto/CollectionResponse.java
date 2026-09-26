package media.collector.collection.dto;

import media.collector.collection.entity.Collection;

/** API representation of a {@link Collection} — a single {@code name} field. */
public record CollectionResponse(String name) {

    public static CollectionResponse from(Collection collection) {
        return new CollectionResponse(collection.getName());
    }
}