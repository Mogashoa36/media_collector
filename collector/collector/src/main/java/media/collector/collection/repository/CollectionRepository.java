package media.collector.collection.repository;

import media.collector.collection.entity.Collection;
import org.springframework.data.jpa.repository.JpaRepository;

/** Data access for {@link Collection} — the primary key is the collection name. */
public interface CollectionRepository extends JpaRepository<Collection, String> {
}