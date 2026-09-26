package media.collector.collection.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import media.collector.collection.dto.CollectionResponse;
import media.collector.collection.entity.Collection;
import media.collector.collection.repository.CollectionRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class CollectionServiceTest {

    @Mock
    private CollectionRepository collections;

    @InjectMocks
    private CollectionService service;

    @Test
    void returnsAllCollections() {
        when(collections.findAll()).thenReturn(List.of(new Collection("Favorites")));

        assertEquals(List.of(new CollectionResponse("Favorites")), service.findAll());
    }

    @Test
    void createsCollectionWithTrimmedName() {
        when(collections.save(any(Collection.class))).thenAnswer(invocation -> invocation.getArgument(0));

        assertEquals("Favorites", service.create("  Favorites  ").name());
        verify(collections).save(new Collection("Favorites"));
    }

    @Test
    void deletesExistingCollection() {
        when(collections.existsById("Favorites")).thenReturn(true);

        service.delete("Favorites");

        verify(collections).deleteById("Favorites");
    }

    @Test
    void doesNotDeleteMissingCollection() {
        when(collections.existsById("Missing")).thenReturn(false);

        service.delete("Missing");

        verify(collections, never()).deleteById("Missing");
    }
}