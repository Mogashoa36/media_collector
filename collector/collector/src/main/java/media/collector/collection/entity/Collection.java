package media.collector.collection.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.Objects;

/**
 * A user-defined folder that {@link media.collector.video.entity.Video} records can
 * be filed under.
 *
 * <p>The name is the natural key, so it is assigned by the application rather than
 * generated. The class is a pure persistence model: HTTP concerns live in
 * {@code CollectionController}/{@code CollectionResponse}.
 */
@Entity
@Table(name = "collections")
public class Collection {

    @Id
    @Column(name = "name", length = 100, nullable = false)
    private String name;

    protected Collection() {
        // Required by JPA.
    }

    public Collection(String name) {
        this.name = name;
    }

    public String getName() {
        return name;
    }

    @Override
    public boolean equals(Object other) {
        if (this == other) {
            return true;
        }
        if (!(other instanceof Collection collection)) {
            return false;
        }
        return Objects.equals(this.name, collection.name);
    }

    @Override
    public int hashCode() {
        return Objects.hashCode(name);
    }

    @Override
    public String toString() {
        return "Collection[name=" + name + "]";
    }
}