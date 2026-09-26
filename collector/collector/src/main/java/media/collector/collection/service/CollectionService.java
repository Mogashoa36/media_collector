package media.collector.collection.service;

import java.util.List;
import media.collector.collection.dto.CollectionResponse;
import media.collector.collection.entity.Collection;
import media.collector.collection.repository.CollectionRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Business logic for collections. */
@Service
@Transactional(readOnly = true)
public class CollectionService {

    private final CollectionRepository collections;

    public CollectionService(CollectionRepository collections) {
        this.collections = collections;
    }

    public List<CollectionResponse> findAll() {
        return collections.findAll().stream().map(CollectionResponse::from).toList();
    }

    @Transactional
    public CollectionResponse create(String name) {
        String normalized = name.trim();
        // Idempotent: re-creating an existing collection is a no-op rather than an error,
        // which keeps the popup's "create while renaming" flow safe.
        return CollectionResponse.from(collections.save(new Collection(normalized)));
    }

    /**
     * Deletes a collection if present. Kept deliberately idempotent (always
     * {@code 204}) because the popup calls it opportunistically.
     */
    @Transactional
    public void delete(String name) {
        if (collections.existsById(name)) {
            collections.deleteById(name);
        }
    }
}