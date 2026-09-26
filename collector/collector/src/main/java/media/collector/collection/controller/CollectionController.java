package media.collector.collection.controller;

import jakarta.validation.Valid;
import java.util.List;
import media.collector.collection.dto.CollectionRequest;
import media.collector.collection.dto.CollectionResponse;
import media.collector.collection.service.CollectionService;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * HTTP surface for collections. Request/response shaping only — all business
 * rules live in {@link CollectionService}.
 */
@RestController
@RequestMapping("/api/collections")
public class CollectionController {

    private final CollectionService collections;

    public CollectionController(CollectionService collections) {
        this.collections = collections;
    }

    @GetMapping
    public List<CollectionResponse> getCollections() {
        return collections.findAll();
    }

    @PostMapping
    public ResponseEntity<CollectionResponse> createCollection(
            @Valid @RequestBody CollectionRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(collections.create(request.name()));
    }

    /** Idempotent: always {@code 204}, whether or not the collection existed. */
    @DeleteMapping("/{name}")
    public ResponseEntity<Void> deleteCollection(@PathVariable String name) {
        collections.delete(name);
        return ResponseEntity.noContent().build();
    }
}